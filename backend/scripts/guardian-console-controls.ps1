# Loaded by the Windows launcher. Keep the owner session local to one Live Box run.
$script:ownerClient=$null
$script:ownerBusy=$false
$script:ownerRequest=$null
$script:unlockUntil=[datetime]::MinValue
$script:cardTest=$null
$script:localConsole=$false

# This optional preference is tied to this Windows user, machine and configured owner.
function Test-LocalConsolePreference([string]$folder,[string]$ownerId) {
    if (!$ownerId) { return $false }
    $path=Join-Path $folder 'console-local.dpapi'
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) { return $false }
    try {
        Add-Type -AssemblyName System.Security
        $data=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($path),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
        return [Text.Encoding]::UTF8.GetString($data) -ceq "console-v1|$env:COMPUTERNAME|$ownerId"
    } catch { return $false }
}

function Confirm-ConsoleAccess {
    if (!(Test-LiveControls)) { return $false }
    if ($script:ownerClient) { return $true }
    if (!$script:localConsole) { return Show-ConsoleOwnerLogin }
    if (!$script:consoleKey) { throw 'Restart Live Box to use the controls on this PC.' }
    $script:ownerClient=New-OwnerClient
    $script:ownerClient.DefaultRequestHeaders.Add('X-Guardian-Console',$script:consoleKey)
    return $true
}

function Test-LiveControls {
    return ($script:mode -eq 'Live' -and $script:announced -and $jobs.ContainsKey('Server') -and !$jobs.Server.Process.HasExited)
}

function New-OwnerClient {
    $handler=[Net.Http.HttpClientHandler]::new()
    $handler.UseProxy=$false
    $handler.AllowAutoRedirect=$false
    $handler.CookieContainer=[Net.CookieContainer]::new()
    $client=[Net.Http.HttpClient]::new($handler)
    $client.Timeout=[timespan]::FromSeconds(5)
    return $client
}

function Disconnect-ConsoleOwner {
    $script:cardTest=$null
    $client=$script:ownerClient
    $script:ownerClient=$null
    $script:ownerRequest=$null
    if (!$client) { return }
    try {
        if (!$script:localConsole -and (Test-LiveControls)) {
            $logout=$client.PostAsync("$browserUrl/api/auth/logout",$null)
            if ($logout.Wait(1000)) { $logout.Result.Dispose() }
        }
    } catch { Log 'Could not confirm sign-out. The control panel cleared its local session.' }
    finally { $client.Dispose() }
}

function Connect-ConsoleOwner([string]$email,[string]$password) {
    if (!(Test-LiveControls)) { throw 'Start Live Box first.' }
    $script:ownerClient=New-OwnerClient
    $body=[Net.Http.StringContent]::new((@{email=$email;password=$password} | ConvertTo-Json -Compress),[Text.Encoding]::UTF8,'application/json')
    $login=$null
    $check=$null
    try {
        $login=$script:ownerClient.PostAsync("$browserUrl/api/auth/login",$body).GetAwaiter().GetResult()
        if ([int]$login.StatusCode -eq 401) { throw 'Check the email and password, then sign in again.' }
        if (!$login.IsSuccessStatusCode) { throw 'Sign-in failed. Check that Live Box is still running.' }
        $check=$script:ownerClient.GetAsync("$browserUrl/api/box-owner").GetAwaiter().GetResult()
        if (!$check.IsSuccessStatusCode -or ($check.Content.ReadAsStringAsync().Result | ConvertFrom-Json).enabled -ne $true) {
            throw 'Only the box owner can use these buttons. Sign in with the owner account.'
        }
    } catch {
        Disconnect-ConsoleOwner
        throw
    } finally {
        $body.Dispose()
        if ($login) { $login.Dispose() }
        if ($check) { $check.Dispose() }
    }
}

function Show-ConsoleOwnerLogin {
    if (!$script:calibration.ownerResidentId) { throw 'Open the tools folder on this PC and run Set-Guardian-Owner.cmd. Then restart Live Box.' }
    $dialog=[Windows.Forms.Form]::new()
    $dialog.Text='Box owner sign-in'
    $dialog.ClientSize=[Drawing.Size]::new(430,280)
    $dialog.StartPosition='CenterParent'
    $dialog.FormBorderStyle='FixedDialog'
    $dialog.MaximizeBox=$false
    $dialog.MinimizeBox=$false
    $dialog.Font=$form.Font
    $null=Label 'Sign in to use the door and buzzer on this PC. This session ends when you stop Live Box or sign out.' 20 16 390 50 $dialog
    $null=Label 'Owner email' 20 74 390 23 $dialog
    $email=Textbox '' 20 98 390 $dialog
    $null=Label 'Password' 20 139 390 23 $dialog
    $password=Textbox '' 20 163 390 $dialog
    $password.UseSystemPasswordChar=$true
    $password.MaxLength=128
    $cancel=Button 'Cancel' 20 218 180 {} $dialog
    $ok=Button 'Sign in' 215 218 195 {} $dialog
    $ok.DialogResult='OK'; $cancel.DialogResult='Cancel'
    $dialog.AcceptButton=$ok; $dialog.CancelButton=$cancel
    try {
        if ($dialog.ShowDialog($form) -ne 'OK') { return $false }
        Set-LaunchStatus 'Signing in' 'Checking your box owner account on this PC.'
        $status.Refresh()
        Connect-ConsoleOwner $email.Text.Trim() $password.Text
        Set-LaunchStatus 'Owner signed in' 'Use the door and buzzer here. Sign out before leaving this PC.'
        return $true
    } finally { $password.Clear(); $dialog.Dispose() }
}

function Start-ConsoleOwnerRequest([ValidateSet('unlock','mute')]$action,[switch]$CardTest) {
    if ($script:ownerRequest -or !$script:ownerClient -or !(Test-LiveControls)) { return }
    if ($action -eq 'unlock' -and [datetime]::UtcNow -lt $script:unlockUntil) { return }
    $content=$null
    if ($CardTest) {
        Set-LaunchStatus 'Registered test card read' 'Checking the empty box and owner permission. Wait for unlock confirmation.'
        $content=[Net.Http.StringContent]::new('{"purpose":"OWNER_CARD_TEST"}',[Text.Encoding]::UTF8,'application/json')
    } elseif ($action -eq 'unlock') {
        if (!$script:consoleKey) { throw 'Restart the control panel and start Live Box again.' }
        Set-LaunchStatus 'Checking the door' 'Waiting for the lock board. The parcel sensor is not needed for this check.'
        $content=[Net.Http.StringContent]::new('{"purpose":"OWNER_CONSOLE"}',[Text.Encoding]::UTF8,'application/json')
        if (!$script:localConsole) { $content.Headers.Add('X-Guardian-Console',$script:consoleKey) }
    } else {
        Set-LaunchStatus 'Waiting for the box' 'Checking the door and connection. The command will not be sent twice.'
    }
    $route=if ($script:localConsole) { 'local-console' } else { 'box-owner' }
    $script:ownerRequest=@{action=$action;task=$script:ownerClient.PostAsync("$browserUrl/api/$route/$action",$content)}
}

function Complete-OwnerCardTest($cameraJob) {
    # Only the camera process started by this owner confirmation can consume it.
    $test=$script:cardTest
    if (!$test -or $test.camera -ne $cameraJob) { return }
    $script:cardTest=$null
    if ($test.clock.Elapsed.TotalSeconds -ge 30 -or $script:ownerRequest -or $script:ownerBusy -or
        !(Test-LiveControls) -or !$script:ownerClient -or $test.client -ne $script:ownerClient -or
        $test.server -ne $jobs.Server -or [datetime]::UtcNow -lt $script:unlockUntil) {
        Set-LaunchStatus 'Card test ended' 'No unlock requested. Check the box and start a new test when ready.'
        return
    }
    Start-ConsoleOwnerRequest 'unlock' -CardTest
}

function Invoke-ConsoleOwnerAction([ValidateSet('unlock','mute')]$action) {
    if ($script:ownerBusy -or $script:ownerRequest -or !(Test-LiveControls)) { return }
    $script:ownerBusy=$true
    $server=$jobs.Server
    try {
        if (!(Confirm-ConsoleAccess)) { return }
        if ($action -eq 'unlock') {
            if ([datetime]::UtcNow -lt $script:unlockUntil) { return }
            if ([Windows.Forms.MessageBox]::Show($form,'Unlock the real box for 5 seconds without checking for a parcel? Keep your hands clear of the latch. Parcel records will stay unchanged.','Unlock the box','YesNo','Warning','Button2') -ne 'Yes') { return }
        }
        if (!(Test-LiveControls) -or $jobs.Server -ne $server -or !$script:ownerClient) { return }
        Start-ConsoleOwnerRequest $action
    } finally { $script:ownerBusy=$false; Update-LauncherActions }
}

function Receive-ConsoleOwnerResult {
    $request=$script:ownerRequest
    if (!$request -or !$request.task.IsCompleted) { return }
    $script:ownerRequest=$null
    $reply=$null
    try {
        $reply=$request.task.GetAwaiter().GetResult()
        $result=$reply.Content.ReadAsStringAsync().Result | ConvertFrom-Json
        if ([int]$reply.StatusCode -in @(401,403)) {
            Disconnect-ConsoleOwner
            if ($script:localConsole) { throw 'Restart Live Box on this PC and check the configured owner.' }
            throw 'Sign in again with the box owner account.'
        }
        if (!$reply.IsSuccessStatusCode -or $result.acknowledged -ne $true) {
            if ($result.error.message) { throw $result.error.message }
            throw 'The box did not confirm the request. Check the door before trying again.'
        }
        if ($request.action -eq 'unlock') {
            $script:unlockUntil=[datetime]::UtcNow.AddSeconds(5)
            Set-LaunchStatus 'Unlock confirmed - open the door now' 'Pull the door open within 5 seconds. Close it when you finish. Parcel records stay unchanged.'
            Log 'The lock board acknowledged one manual unlock.'
        } else {
            Set-LaunchStatus 'Buzzer off' 'The reminder will work again the next time the door opens.'
            Log 'The lock board confirmed that the buzzer is off.'
        }
    } catch {
        $reason=if ($reply) { $_.Exception.Message } else { 'No reply. Check the box before trying again. No automatic retry was made.' }
        Set-LaunchStatus 'Box control not confirmed' $reason
        Log "Box control not confirmed. $reason"
    } finally { if ($reply) { $reply.Dispose() } }
}
