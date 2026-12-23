param([switch]$SmokeTest, [switch]$UiSmokeTest, [switch]$StartLiveShare, [switch]$CheckLiveDatabasePath, [switch]$WatchDistance, [switch]$StartLive)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Net.Http
[Windows.Forms.Application]::EnableVisualStyles()

$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$backend = Join-Path $root 'backend'
$webRoot = Join-Path $root 'Smart Parcel Management System UI\dist'
$local = Join-Path $root '.guardian-local'
if ($UiSmokeTest) {
    $local=Join-Path ([IO.Path]::GetTempPath()) ('guardian-ui-smoke-' + [guid]::NewGuid().ToString('N'))
}
$settingsPath = Join-Path $local 'setup.json'
$webPort=3000
if ($SmokeTest -or $UiSmokeTest) {
    # Smoke runs must never address an existing Live Box server.
    $probe=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
    try { $probe.Start(); $webPort=$probe.LocalEndpoint.Port } finally { $probe.Stop() }
}
$browserUrl = "http://127.0.0.1:$webPort"
$psExe = Join-Path $PSHOME 'powershell.exe'
$nodeExe = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
$jobs = @{}
$script:lastUsb = $null
$script:lastUsbAt = [datetime]::MinValue
$script:calibration = $null
$script:rehearsalPath = $null
$script:rehearsalSeedStarted = $false
$script:mode = $null
$script:announced = $false
$script:cameraFrame = $null
$script:cameraStartProblem = $null
$cameraHttp = [Net.Http.HttpClient]::new()
$cameraHttp.Timeout = [timespan]::FromMilliseconds(900)
$script:cameraPoll = $null
$script:nextCameraPoll = [datetime]::MinValue
$script:autoTicket = $null
$script:suppressedTicket = $null
$script:cameraEndingAt = $null
. (Join-Path $PSScriptRoot 'guardian-console-controls.ps1')
$script:startingLiveShare = $StartLiveShare -and !$SmokeTest -and !$UiSmokeTest
$script:liveStartRequested = $false
$script:readyPoll = $null
$script:nextReadyPoll = [datetime]::MinValue
$script:startDeadline = [datetime]::MaxValue

function Start-Child($name, $exe, [string[]]$argv, $vars = @{}) {
    if ($jobs.ContainsKey($name)) { throw "$name is already running." }
    if (!$exe) { throw 'Node.js is missing. Install it before launching the demo.' }
    $p = [Diagnostics.Process]::new()
    $p.StartInfo.FileName = $exe
    # Windows project paths and validated options contain no embedded double quotes.
    foreach ($arg in $argv) { if ($arg.Contains('"') -or $arg.EndsWith('\')) { throw 'Invalid launch argument.' } }
    $p.StartInfo.Arguments = ($argv | ForEach-Object { '"' + $_ + '"' }) -join ' '
    $p.StartInfo.WorkingDirectory = $backend
    $p.StartInfo.UseShellExecute = $false
    $p.StartInfo.CreateNoWindow = $true
    $p.StartInfo.RedirectStandardInput = $true
    $p.StartInfo.RedirectStandardOutput = $true
    $p.StartInfo.RedirectStandardError = $true
    foreach ($key in $vars.Keys) { $p.StartInfo.EnvironmentVariables[$key] = [string]$vars[$key] }
    if (!$p.Start()) { $p.Dispose(); throw "Could not start $name." }
    $job = [pscustomobject]@{ Process=$p; Output=$p.StandardOutput.ReadLineAsync(); Error=$p.StandardError.ReadLineAsync(); Lines=[Collections.Generic.List[string]]::new(); SawReady=$false }
    $jobs[$name] = $job
    return $job
}

function Read-Child($job) {
    foreach ($kind in 'Output','Error') {
        $reader = if ($kind -eq 'Output') { $job.Process.StandardOutput } else { $job.Process.StandardError }
        for ($i=0; $i -lt 60 -and $null -ne $job.$kind -and $job.$kind.IsCompleted; $i++) {
            $line = $job.$kind.GetAwaiter().GetResult()
            if ($null -eq $line) { $job.$kind = $null; break }
            $job.Lines.Add($line)
            $job.$kind = $reader.ReadLineAsync()
        }
    }
}
function Wait-Child($job, [int]$seconds) {
    $clock = [Diagnostics.Stopwatch]::StartNew()
    do {
        Read-Child $job
        if ($job.Process.HasExited -and $null -eq $job.Output -and $null -eq $job.Error) { return }
        Start-Sleep -Milliseconds 100
    } while ($clock.Elapsed.TotalSeconds -lt $seconds)
    throw 'The operation timed out.'
}
function Close-Child([string]$name) {
    if (!$jobs.ContainsKey($name)) { return }
    $job = $jobs[$name]
    $p = $job.Process
    if (!$p.HasExited) {
        try { $p.StandardInput.Close() } catch { }
        if ($name -notin @('Server','Share') -or !$p.WaitForExit(2500)) {
            try { if (!$p.HasExited) { $p.Kill() }; [void]$p.WaitForExit(1500) } catch { }
        }
    }
    if ($name -eq 'Camera' -and $script:cameraFrame) {
        Remove-Item -LiteralPath $script:cameraFrame -ErrorAction SilentlyContinue
        $script:cameraFrame = $null
    }
    $p.Dispose()
    $jobs.Remove($name)
}
function Get-Database([string]$mode) {
    if ($mode -eq 'Rehearsal') {
        if (!$script:rehearsalPath) { throw 'Start Rehearsal first.' }
        return (Join-Path $script:rehearsalPath 'rehearsal.db')
    }
    if (!$nodeExe) { throw 'Node.js is missing.' }
    if ($env:DATABASE_URL -eq 'file::memory:') {
        throw 'This window opened with a temporary test database. Close it and double-click Parcel Guardian.cmd in the project folder.'
    }
    $problem='Live Box needs a valid database file. Check the database path in backend\.env and reopen Parcel Guardian.cmd.'
    try { $result = @(& $nodeExe (Join-Path $PSScriptRoot 'guardian-db-path.mjs') 2>$null) }
    catch { throw $problem }
    if ($LASTEXITCODE -or $result.Count -ne 1) { throw $problem }
    return [string]$result[0]
}
function Get-LiveDatabaseFile {
    $db=Get-Database 'Live'
    try { $db=[IO.Path]::GetFullPath($db) }
    catch { throw 'The Live Box database path is invalid. Check backend\.env and reopen Parcel Guardian.cmd.' }
    if (!(Test-Path -LiteralPath $db -PathType Leaf)) {
        throw 'The Live Box database file was not found. Check the database path in backend\.env.'
    }
    return $db
}
if ($CheckLiveDatabasePath) {
    $null=Get-LiveDatabaseFile
    Write-Output 'Live Box database path valid. No database or USB device was opened.'
    exit 0
}
function Get-Calibration([string[]]$values) {
    $numbers = foreach ($value in $values) {
        $n = [double]0
        if ($value -notmatch '^\d{1,3}(?:\.\d{1,4})?$' -or ![double]::TryParse($value,[Globalization.NumberStyles]::AllowDecimalPoint,[Globalization.CultureInfo]::InvariantCulture,[ref]$n)) {
            throw 'Enter all three measured limits in cm (use a decimal point).'
        }
        $n
    }
    if ($numbers.Count -ne 3 -or $numbers[0] -lt 2 -or $numbers[0] -ge $numbers[1] -or $numbers[1] -ge $numbers[2] -or $numbers[2] -gt 400) {
        throw 'Use 2 <= parcel maximum < empty minimum < empty maximum <= 400 cm.'
    }
    return $values
}
function Assert-PortFree([int]$port) {
    if (@([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() | Where-Object Port -EQ $port).Count) {
    if ($port -eq 3000) { throw 'The website address is already in use. Use the Parcel Guardian window that is already running, or close the other app and try again.' }
    throw 'Sharing is already running in another window. Stop sharing there before trying again.'
    }
}
function Start-DemoServer([string]$mode,[string]$db,[string]$portName,[string[]]$limits,[string]$runId='', [string]$emptyBaseline='', [switch]$DisableCourierCamera) {
    $syntheticRoot = [IO.Path]::GetFullPath((Join-Path $root '.guardian-local')) + [IO.Path]::DirectorySeparatorChar
    if ($mode -eq 'Live' -and [IO.Path]::GetFullPath($db).StartsWith($syntheticRoot,[StringComparison]::OrdinalIgnoreCase)) {
        throw 'Live Box cannot use a rehearsal database. Select the real SQLite database in backend\.env.'
    }
    Assert-PortFree $webPort
    if (!(Test-Path -LiteralPath (Join-Path $webRoot 'index.html'))) { throw 'Open Tools and click Build website, then try starting again.' }
    if (!$nodeExe) { throw 'Node.js is missing. Install it and reopen the launcher.' }
    if (!(Test-Path -LiteralPath (Join-Path $backend 'node_modules\tsx'))) { throw 'Project dependencies are missing. See README.md for first-time setup.' }
    [void][IO.Directory]::CreateDirectory((Split-Path -LiteralPath $db))
    $dbUrl = 'file:' + $db.Replace('\','/')
    $dotenvPath = Join-Path $local 'rehearsal-no-env'
    if ($mode -eq 'Rehearsal') {
        # This Windows Prisma engine can migrate an existing empty file, but fails to create it.
        if (!(Test-Path -LiteralPath $db -PathType Leaf)) {
            [IO.File]::Open($db, [IO.FileMode]::CreateNew).Dispose()
        }
        $migrate = Start-Child 'Migration' $nodeExe @('node_modules/prisma/build/index.js','migrate','deploy','--config','prisma7.config.ts') @{DATABASE_URL=$dbUrl;DOTENV_CONFIG_PATH=$dotenvPath}
        try {
            Wait-Child $migrate 35
            if ($migrate.Process.ExitCode -ne 0) { throw "Could not prepare the rehearsal database. $($migrate.Lines -join ' ')" }
        } finally { Close-Child 'Migration' }
    } elseif (!(Test-Path -LiteralPath $db -PathType Leaf)) {
        throw 'The live SQLite file does not exist. Live mode does not create or migrate it automatically.'
    }
    $isLive = $mode -eq 'Live'
    $script:localConsole = $isLive -and (Test-LocalConsolePreference $local $script:calibration.ownerResidentId)
    $script:consoleKey = if ($isLive) { [guid]::NewGuid().ToString('N') } else { '' }
    $vars = @{
        PORT=[string]$webPort;HOST='127.0.0.1';NODE_ENV='development';DATABASE_URL=$dbUrl;
        GUARDIAN_WEB_ROOT=$webRoot;GUARDIAN_LAUNCHED='1';GUARDIAN_REHEARSAL_ID=$runId;
        GUARDIAN_HARDWARE=$(if($isLive){'1'}else{'0'});
        GUARDIAN_CONSOLE_KEY=$script:consoleKey;
        GUARDIAN_LOCAL_CONSOLE=$(if($script:localConsole){'1'}else{'0'});
        GUARDIAN_COURIER_CAMERA_DISABLED=$(if($DisableCourierCamera){'1'}else{'0'});
        ENABLE_MOCK_DEVICE_EVENTS=$(if($isLive){'false'}else{'true'});
        GUARDIAN_DEVKIT_PORT=$portName;
        GUARDIAN_EMPTY_BASELINE_CM=$emptyBaseline;
        GUARDIAN_BOX_OWNER_ID=$(if($isLive){[string]$script:calibration.ownerResidentId}else{''});
        GUARDIAN_PRESENT_MAX_CM=$limits[0];GUARDIAN_EMPTY_MIN_CM=$limits[1];GUARDIAN_EMPTY_MAX_CM=$limits[2]
    }
    if (!$isLive) { $vars.TELEGRAM_BOT_TOKEN=''; $vars.DOTENV_CONFIG_PATH=$dotenvPath }
    elseif (Test-Path -LiteralPath (Join-Path $local 'telegram.dpapi')) {
        try {
            Add-Type -AssemblyName System.Security
            $protected = [IO.File]::ReadAllText((Join-Path $local 'telegram.dpapi'))
            $plain = [Security.Cryptography.ProtectedData]::Unprotect(
                [Convert]::FromBase64String($protected), $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
            try { $vars.TELEGRAM_BOT_TOKEN = [Text.Encoding]::UTF8.GetString($plain) }
            finally { [Array]::Clear($plain,0,$plain.Length) }
        } catch {
            $vars.TELEGRAM_BOT_TOKEN=''
            Log 'Telegram alerts are off. Run Set-Guardian-Telegram on this Windows account.'
        }
    }
    return (Start-Child 'Server' $nodeExe @('--import','tsx','src/server.ts') $vars)
}

if ($SmokeTest) {
    if (!$nodeExe) { throw 'No Node.' }
    $work = Join-Path ([IO.Path]::GetTempPath()) ('guardian-launcher-smoke-' + [guid]::NewGuid().ToString('N'))
    try {
        $priorUrl=$env:DATABASE_URL
        try {
            $env:DATABASE_URL='file::memory:'
            $null=Get-LiveDatabaseFile
            throw 'Live Box accepted an in-memory database.'
        } catch {
            if ($_.Exception.Message -notlike 'This window opened with a temporary test database.*') { throw }
        } finally { $env:DATABASE_URL=$priorUrl }
        $null = Get-Calibration @('6','17','18')
        try { $null = Get-Calibration @('17','16','18'); throw 'Accepted invalid calibration' } catch { if ($_.Exception.Message -eq 'Accepted invalid calibration') { throw } }
        try {
            $null = Start-DemoServer 'Live' (Join-Path $root '.guardian-local\rehearsals\test\rehearsal.db') 'COM5' @('6','17','18')
            throw 'Live mode accepted a rehearsal database.'
        } catch {
            if ($_.Exception.Message -notlike 'Live Box cannot use a rehearsal database.*') { throw }
        }
        $runId = [guid]::NewGuid().ToString('N')
        $null = Start-DemoServer 'Rehearsal' (Join-Path $work 'smoke.db') '' @('','','') $runId
        $clock = [Diagnostics.Stopwatch]::StartNew()
        $ready = $false
        do {
            Read-Child $jobs.Server
            if ($jobs.Server.Process.HasExited) { throw ($jobs.Server.Lines -join "\n") }
            try {
                $ready = (Invoke-RestMethod "$browserUrl/ready" -TimeoutSec 2).status -eq 'ready'
            } catch { Start-Sleep -Milliseconds 350 }
        } while (!$ready -and $clock.Elapsed.TotalSeconds -lt 20)
        if (!$ready) { throw 'Rehearsal web service did not start.' }
        if ((Invoke-RestMethod "$browserUrl/api/courier/device-mode").mode -ne 'MOCK') { throw 'Rehearsal mode is not MOCK.' }
        foreach ($page in '/', '/courier') {
            $view = Invoke-WebRequest -UseBasicParsing "$browserUrl$page"
            if ($view.StatusCode -ne 200 -or $view.Content -notmatch '<div id="root"') { throw "Missing application shell at $page" }
        }
        $asset = [regex]::Match($view.Content,'src="(/assets/[^"]+\.js)"').Groups[1].Value
        if (!$asset -or (Invoke-WebRequest -UseBasicParsing "$browserUrl$asset").StatusCode -ne 200) { throw 'Built browser JavaScript unavailable.' }
        try {
            Invoke-WebRequest -UseBasicParsing "$browserUrl/api/courier/verify-qr" -Method POST -Headers @{'x-guardian-camera'='1'} -ContentType 'image/jpeg' -Body ([byte[]]@(1,2)) | Out-Null
            throw 'Hardware camera header unexpectedly accepted in rehearsal.'
        } catch { if ($null -eq $_.Exception.Response -or [int]$_.Exception.Response.StatusCode -ne 409) { throw } }
        $qr = Start-Child 'QR' $nodeExe @('scripts/guardian-rehearse.mjs',$runId,(Join-Path $work 'QR'),'exercise') @{GUARDIAN_REHEARSAL_PORT=$webPort}
        Wait-Child $qr 12
        if ($qr.Process.ExitCode -ne 0 -or @(Get-ChildItem (Join-Path $work 'QR') -Filter '*.png').Count -ne 2) { throw ("Rehearsal exercise failed: " + ($qr.Lines -join [Environment]::NewLine)) }
        $qr.Lines | Write-Output
        $dbPreview = Start-Child 'DB Preview' $nodeExe @('--no-warnings','--experimental-sqlite','scripts/guardian-db-preview.mjs',(Join-Path $work 'smoke.db'))
        Wait-Child $dbPreview 12
        $parcelRows = @($dbPreview.Lines -join '' | ConvertFrom-Json)
        if ($dbPreview.Process.ExitCode -ne 0 -or $parcelRows.Count -ne 1 -or
            $parcelRows[0].trackingNumber -ne 'PG-DEMO-001' -or $parcelRows[0].status -ne 'COLLECTED') { throw 'Read-only database preview failed.' }
        Write-Output "Launcher smoke OK: isolated SQLite migrations and read-only preview, Rehearsal, Resident, Courier, JS asset, camera refusal, and QR cards."
    } finally {
        Close-Child 'DB Preview'
        Close-Child 'QR'
        Close-Child 'Server'
        Assert-PortFree $webPort
    }
    exit 0
}

$form = [Windows.Forms.Form]::new()
$form.Text = 'Parcel Guardian | Control panel'
$form.ClientSize = [Drawing.Size]::new(828,610)
$form.MinimumSize = [Drawing.Size]::new(844,649)
$form.StartPosition = 'CenterScreen'
$form.Font = [Drawing.Font]::new('Segoe UI',10)
$tabs = [Windows.Forms.TabControl]::new()
$tabs.Location = [Drawing.Point]::new(22,94)
$tabs.Size = [Drawing.Size]::new(784,490)
$tabs.Anchor = 'Top,Bottom,Left,Right'
$startPage = [Windows.Forms.TabPage]::new('Start')
$tools = [Windows.Forms.TabPage]::new('Tools')
$activity = [Windows.Forms.TabPage]::new('Activity log')
foreach ($page in @($startPage,$tools,$activity)) { $page.UseVisualStyleBackColor=$true; $tabs.TabPages.Add($page) }
$form.Controls.Add($tabs)
function Label($caption,$x,$y,$w,$h,$parent=$startPage) {
    $control = [Windows.Forms.Label]::new()
    $control.Text=$caption; $control.Location=[Drawing.Point]::new($x,$y); $control.Size=[Drawing.Size]::new($w,$h)
    $parent.Controls.Add($control); return $control
}
function Textbox($value,$x,$y,$w,$parent=$startPage) {
    $control = [Windows.Forms.TextBox]::new()
    $control.Text=$value; $control.Location=[Drawing.Point]::new($x,$y); $control.Width=$w
    $parent.Controls.Add($control); return $control
}
function Button($caption,$x,$y,$w,$handler,$parent=$startPage) {
    $control = [Windows.Forms.Button]::new()
    $control.Text=$caption; $control.Location=[Drawing.Point]::new($x,$y); $control.Size=[Drawing.Size]::new($w,36)
    $control.Add_Click($handler); $parent.Controls.Add($control); return $control
}
function Section($x,$y,$w,$h) {
    $panel = [Windows.Forms.Panel]::new()
    $panel.Location=[Drawing.Point]::new($x,$y); $panel.Size=[Drawing.Size]::new($w,$h)
    $panel.BorderStyle='FixedSingle'
    $startPage.Controls.Add($panel); return $panel
}
function Log([string]$message) {
    $message = $message -replace '\x1b\[[0-?]*[ -/]*[@-~]', ''
    if ($output.TextLength -gt 24000) { $output.Text = $output.Text.Substring($output.TextLength-16000) }
    $output.AppendText($message + [Environment]::NewLine)
}
function Set-LaunchStatus([string]$title,[string]$detail) {
    $statusTitle.Text=$title
    $statusDetail.Text=$detail
    $statusTitle.AccessibleDescription=$detail
}
function In-Ui([scriptblock]$action) {
    try { & $action }
    catch {
        Set-LaunchStatus 'Action needs attention' $_.Exception.Message
        Log ("Error: " + $_.Exception.Message)
    }
}
function Show-Url([string]$path) {
    if (!$script:announced) { throw 'Choose Start Live Box or Start Rehearsal and wait for the website to open.' }
    if ($path -eq '/courier' -and $script:cameraStartProblem) { throw 'Courier delivery needs the box camera. You can still sign in as the box owner on this PC.' }
    if ($script:mode -eq 'Rehearsal' -and $path -eq '/courier') { $path='/courier?rehearsal=1' }
    if (!$UiSmokeTest) { Start-Process ($browserUrl+$path) }
}
$heading = Label 'Parcel Guardian' 22 13 770 48 $form
$heading.Font=[Drawing.Font]::new('Segoe UI',22,[Drawing.FontStyle]::Bold)
$modeHint=Label '' 24 61 770 25 $form
$liveCard=Section 15 16 363 146
$practiceCard=Section 394 16 363 146
$liveControls=Section 394 16 363 146
$liveControls.Visible=$false
$controlTitle=Label 'Live Box controls' 15 12 330 28 $liveControls
$liveTitle=Label 'Use the real box' 15 12 330 28 $liveCard
$practiceTitle=Label 'Practice without the box' 15 12 330 28 $practiceCard
foreach ($title in @($liveTitle,$practiceTitle,$controlTitle)) { $title.Font=[Drawing.Font]::new('Segoe UI',13,[Drawing.FontStyle]::Bold) }
$liveHint=Label '' 15 47 328 49 $liveCard
$liveDistance=Label '' 15 41 328 29 $liveCard
$liveDistance.Font=[Drawing.Font]::new('Segoe UI',13,[Drawing.FontStyle]::Bold)
$liveDistance.Visible=$false
$liveDoor=Label '' 15 71 328 24 $liveCard
$liveDoor.Visible=$false
$practiceHint=Label '' 15 47 328 49 $practiceCard
$status=Section 15 179 742 110
$statusTitle=Label '' 15 11 707 27 $status
$statusTitle.Font=[Drawing.Font]::new('Segoe UI',13,[Drawing.FontStyle]::Bold)
$statusDetail=Label '' 15 43 707 61 $status
Set-LaunchStatus 'Choose how to start' 'Click Start Live Box for a real delivery, or Start Rehearsal to practice. The website buttons become available when startup finishes.'

function Start-UsbCheck([switch]$ForLiveStart) {
    if ($jobs.ContainsKey('Server')) { throw 'Stop the demo before checking USB ports.' }
    if ($jobs.ContainsKey('USB')) { throw 'A USB check is already running. Wait for it to finish.' }
    $script:lastUsb=$null
    $arguments=@('-NoProfile','-ExecutionPolicy','Bypass','-File',(Join-Path $PSScriptRoot 'inspect-guardian-usb.ps1'))
    if ($ForLiveStart) { $arguments+= '-ConnectionOnly' }
    $null=Start-Child 'USB' $psExe $arguments
    $script:liveStartRequested=[bool]$ForLiveStart
    Set-LaunchStatus 'Checking the USB connections' 'Keep the lock board plugged into this PC. The check does not open the lock.'
    Log 'Reading USB status. No image capture, flash or unlock.'
}
$toolsStatus=Label 'Box setup' 17 15 708 30 $tools
$toolsStatus.Font=[Drawing.Font]::new('Segoe UI',13,[Drawing.FontStyle]::Bold)
$usb=Button 'Check USB and distance' 17 95 224 { In-Ui { Start-UsbCheck } } $tools
$distanceButton=Button 'Show distance (cm)' 513 95 224 { In-Ui { Switch-DistanceMonitor } } $tools
$distanceTitle=Label 'Live distance' 17 300 720 37 $tools
$distanceTitle.Font=[Drawing.Font]::new('Segoe UI',17,[Drawing.FontStyle]::Bold)
$distanceDetail=Label 'Click Show distance (cm) to read the sensor without starting the website.' 17 344 720 60 $tools
$script:distanceReading=$null
$script:distanceError=''
function Switch-DistanceMonitor {
    if ($jobs.ContainsKey('Distance')) {
        Close-Child 'Distance'
        $script:distanceReading=$null
    } elseif (!$jobs.ContainsKey('Server') -and !$jobs.ContainsKey('USB') -and !$jobs.ContainsKey('Build')) {
        $script:distanceError=''
        $script:distanceReading=$null
        $null=Start-Child 'Distance' $psExe @('-NoProfile','-ExecutionPolicy','Bypass','-File',
            (Join-Path $PSScriptRoot 'inspect-guardian-usb.ps1'),'-WatchDistanceForPanel',[string]$PID)
    }
    Update-LauncherActions
}
function Receive-DistanceReading([string]$line) {
    if ($line -cnotmatch '^PG1 (\d{1,10}) \d{1,10} (CLOSED|OPEN|UNKNOWN) [A-Z_]+ (ON|OFF) (\d{1,5})$') { return }
    if ($script:distanceReading -and $script:distanceReading.seq -eq $Matches[1]) { return }
    $cm=[double]$Matches[4] * 0.0343 / 2
    $value=if ($cm -eq 0) { 'No echo' } elseif ($cm -lt 2 -or $cm -gt 400) { 'Out of range' }
        else { $cm.ToString('F2',[Globalization.CultureInfo]::InvariantCulture) + ' cm' }
    $script:distanceReading=@{seq=$Matches[1];at=[datetime]::UtcNow;value=$value;door=$Matches[2];buzzer=$Matches[3]}
}
function Update-DistanceDisplay($watching,$liveMode,$ready) {
    $showLive=$liveMode -and $ready
    $liveDistance.Visible=$showLive
    $liveDoor.Visible=$showLive
    $liveHint.Visible= !$showLive
    if (!$showLive -and !$watching) {
        $script:distanceReading=$null
        $distanceTitle.Text='Live distance'
        $distanceDetail.Text=if ($script:distanceError) { $script:distanceError }
            elseif ($jobs.ContainsKey('Server')) { 'Stop the current run before starting the sensor check.' }
            else { 'Click Show distance (cm) to read the sensor without starting the website.' }
        return
    }
    $r=$script:distanceReading
    if (!$r -or ([datetime]::UtcNow-$r.at).TotalMilliseconds -gt 1500) {
        $title='Distance: Waiting...'
        $detail='Check the lock board USB connection.'
    } else {
        $title='Distance: '+$r.value
        $detail='Door: '+$r.door+'     Buzzer: '+$r.buzzer
    }
    $distanceTitle.Text=$title
    $distanceDetail.Text=$detail
    $liveDistance.Text=$title
    $liveDoor.Text=$detail
}
$preview=Button 'View parcel records' 17 193 224 { In-Ui {
    $dbMode=if($script:mode -eq 'Rehearsal'){'Rehearsal'}else{'Live'}
    $path=Get-Database $dbMode
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw "SQLite file not found: $path" }
    $job=Start-Child 'DB Preview' $nodeExe @('--no-warnings','--experimental-sqlite','scripts/guardian-db-preview.mjs',$path)
    $job | Add-Member -NotePropertyName DbMode -NotePropertyValue $dbMode
    $job | Add-Member -NotePropertyName DbPath -NotePropertyValue $path
} } $tools
$firmware=Button 'Open DevKit sketch folder' 513 239 224 { In-Ui {
    Start-Process explorer.exe -ArgumentList ('"' + (Join-Path $root 'hardware\Parcel_Guardian_DevKit') + '"')
} } $tools
$practiceQr=Button 'Open practice QR cards' 15 99 330 { In-Ui {
    if (!$script:rehearsalPath) { throw 'Start Rehearsal first.' }
    $qrFolder=Join-Path $script:rehearsalPath 'QR'
    if (!(Test-Path -LiteralPath (Join-Path $qrFolder '02-registered.png'))) { throw 'Wait for rehearsal QR cards to be prepared.' }
    Start-Process explorer.exe -ArgumentList ('"' + $qrFolder + '"')
} } $practiceCard
$baselineStatus=Label 'Empty the box and close the lid. Click Check USB and distance, then save the empty box reading.' 17 52 720 42 $tools
$save=Button 'Save empty box reading' 265 95 224 { In-Ui {
    if ($jobs.ContainsKey('Server')) { throw 'Stop Live Box before changing its empty reference.' }
    $device = $script:lastUsb.devKit
    $samples = @($device.emptyCandidateCm)
    if ($device.protocol -ne 'PG1' -or $samples.Count -ne 24) {
        throw 'Empty the box, close the lid and click Check USB and distance before saving.'
    }
    if (@($samples | Where-Object { $_ -le 3.5 -or $_ -gt 400 }).Count) { throw 'The empty box echoes are outside the supported range.' }
    [void][IO.Directory]::CreateDirectory($local)
    $script:calibration = [pscustomobject]@{emptyBaselineCm=$samples;ownerResidentId=$script:calibration.ownerResidentId}
    $script:calibration | ConvertTo-Json | Set-Content -LiteralPath $settingsPath -Encoding UTF8
    $baselineStatus.Text = 'Empty box reading saved. Check it again if the sensor or the box moves.'
    Set-LaunchStatus 'Box setup saved' 'Return to Start and click Start Live Box.'
    Log 'Empty reference saved on this PC.'
} } $tools
$null=Label 'Files and maintenance' 17 153 720 32 $tools
$rehearse=Button 'Start Rehearsal' 15 99 330 { In-Ui {
    if ($jobs.ContainsKey('Server') -or $jobs.ContainsKey('USB') -or $jobs.ContainsKey('Build')) { throw 'Wait for the current operation or stop the previous demo.' }
    $script:rehearsalId=[guid]::NewGuid().ToString('N')
    $script:rehearsalPath=Join-Path (Join-Path $local 'rehearsals') $script:rehearsalId
    $script:rehearsalSeedStarted=$false
    Set-LaunchStatus 'Starting the rehearsal' 'Setting up sample parcels. The Resident website will open when it is ready.'
    $status.Refresh()
    $null=Start-DemoServer 'Rehearsal' (Get-Database 'Rehearsal') '' @('','','') $script:rehearsalId
    $script:mode='Rehearsal'; $script:announced=$false
    $script:startDeadline=[datetime]::UtcNow.AddSeconds(45)
    Log 'Starting rehearsal. No physical commands or Telegram messages.'
} } $practiceCard
function Get-LockBoardStartProblem($result) {
    if ($result.devKit.count -eq 0 -and $result.camera.count -eq 0) {
        return 'Plug in the lock board USB cable and click Start Live Box again. Plug in the camera too if you want to accept deliveries.'
    }
    if ($result.devKit.status -eq 'NOT_UNIQUELY_IDENTIFIED') {
        return 'The lock board was not found. Check its USB cable and disconnect any extra ESP32 boards, then click Start Live Box again.'
    }
    if ($result.devKit.protocol -eq 'LEGACY') {
        return 'The lock board is running an older setup. Use Tools to locate the current DevKit sketch, or choose Start Rehearsal.'
    }
    if ($result.devKit.status -eq 'PORT_ACCESS_DENIED') {
        return 'Windows could not open the lock board USB connection. Close any serial monitor using the lock board, then try again.'
    }
    if ($result.devKit.protocol -ne 'PG1') {
        return 'The lock board is connected but is not sending its status. Reconnect its USB cable at the PC, then click Start Live Box.'
    }
    return $null
}
function Get-CameraStartProblem($camera) {
    if ($camera.status -eq 'NOT_UNIQUELY_IDENTIFIED') {
        return 'The box camera was not found. Check its USB cable and disconnect any extra camera adapters.'
    }
    if ($camera.status -eq 'CAMERA_INIT_FAILED') {
        return 'The camera did not start. Reconnect its USB cable at the PC. If it still fails, unplug the camera USB before checking the flat cable behind the lens.'
    }
    if ($camera.status -eq 'PORT_ACCESS_DENIED') {
        return 'Windows could not open the camera USB connection. Close any program using the box camera.'
    }
    if ($camera.status -ne 'SERIAL_CAMERA_READY') {
        return 'The box camera did not reply. Reconnect its USB cable at the PC.'
    }
    return $null
}
function Request-LiveStart {
    if ($jobs.ContainsKey('Server') -or $jobs.ContainsKey('USB') -or $jobs.ContainsKey('Build')) { throw 'Stop the current run or wait for the current check to finish.' }
    Assert-PortFree $webPort
    if (!$script:calibration) {
        throw 'Open Tools. Empty the box and close the lid, then click Check USB and distance and Save empty box reading.'
    }
    if (!(Test-Path -LiteralPath (Join-Path $webRoot 'index.html'))) { throw 'Open Tools and click Build website, then try starting again.' }
    $script:liveDatabaseFile=Get-LiveDatabaseFile
    Start-UsbCheck -ForLiveStart
}
function Start-LiveBox {
    if ($jobs.ContainsKey('Server') -or $jobs.ContainsKey('USB') -or $jobs.ContainsKey('Build')) { throw 'Wait for the current operation or stop the previous demo.' }
    if (!$script:lastUsb -or ([datetime]::UtcNow-$script:lastUsbAt).TotalMinutes -gt 10) { throw 'Click Start Live Box to check the USB connections again.' }
    $problem=Get-LockBoardStartProblem $script:lastUsb
    if ($problem) {
        $script:startingLiveShare=$false
        Set-LaunchStatus 'Live Box could not start' $problem
        Log "USB startup check: $problem"
        return
    }
    $cameraProblem=Get-CameraStartProblem $script:lastUsb.camera
    if (!$script:calibration) { throw 'Open Tools and save the empty box reading first.' }
    $limits = @('','','')
    $emptyBaseline = ''
    if ($script:calibration.emptyBaselineCm) {
        $emptyBaseline = ConvertTo-Json -InputObject @($script:calibration.emptyBaselineCm) -Compress
    } else {
        $limits = @(Get-Calibration @($script:calibration.presentMax,$script:calibration.emptyMin,$script:calibration.emptyMax))
    }
    $db=$script:liveDatabaseFile
    $job=Start-DemoServer 'Live' $db $script:lastUsb.devKit.port $limits -emptyBaseline $emptyBaseline -DisableCourierCamera:([bool]$cameraProblem)
    $job | Add-Member -NotePropertyName Database -NotePropertyValue $db
    $script:cameraStartProblem=$cameraProblem
    $script:mode='Live'; $script:announced=$false
    $script:startDeadline=[datetime]::UtcNow.AddSeconds(35)
    if ($cameraProblem) {
        $script:startingLiveShare=$false
        Set-LaunchStatus 'Starting Live Box without the camera' 'The lock board replied. Waiting for the website to open on this PC.'
        Log "Camera check: $cameraProblem"
    } else {
        Set-LaunchStatus 'Starting Live Box' 'The USB connections passed. Waiting for the website and its data to be ready.'
        Log 'Starting Live Box. The camera will start when a Courier creates a delivery QR.'
    }
}
$live=Button 'Start Live Box' 15 99 330 { In-Ui { Request-LiveStart } } $liveCard
function Start-CameraScan([string]$ticketId,[switch]$OwnerCardTest) {
    $script:cameraFrame = Join-Path ([IO.Path]::GetTempPath()) ('guardian-camera-' + [guid]::NewGuid() + '.jpg')
    $arguments=@('-NoProfile','-ExecutionPolicy','Bypass','-File',(Join-Path $root 'hardware\ESP32_CAM_Camera_Test_Draft\Start-Guardian-Camera.ps1'),'-CameraPort',$script:lastUsb.camera.port,'-FramePath',$script:cameraFrame)
    $arguments+='-SingleScan'
    if ($OwnerCardTest) { $arguments+='-OwnerCardTest' }
    if ($ticketId) { $arguments+=@('-TicketId',$ticketId) }
    $cameraJob=Start-Child 'Camera' $psExe $arguments
    $script:cameraEndingAt=$null
    if ($OwnerCardTest) {
        $script:cardTest=@{camera=$cameraJob;server=$jobs.Server;client=$script:ownerClient;clock=[Diagnostics.Stopwatch]::StartNew()}
        Set-LaunchStatus 'Starting the card test' 'Wait for Camera ready. Keep hands clear of the latch. Cancel this test to stop scanning.'
        Log 'Owner confirmed one registered-card test for up to 30 seconds.'
        return
    }
    $scanner.Text='Stop QR scan'
    Set-LaunchStatus 'Starting the box camera' 'A valid delivery QR will unlock the real box for 5 seconds. Keep hands clear of the latch.'
    Log 'Starting the box camera.'
}
function Stop-CameraScan {
    $script:cardTest=$null
    Close-Child 'Camera'
    $script:autoTicket=$null
    $script:cameraEndingAt=$null
    $scanner.Text='Scan delivery QR'
}
function Show-CameraFeedback([string]$line) {
    switch -Wildcard ($line) {
        'Owner test ready*' { Set-LaunchStatus 'Camera ready - owner test' 'Show 02-registered.png now. A match can unlock this empty box once. No parcel will be registered.' }
        'Wrong test card*' { Set-LaunchStatus 'QR read - wrong card' 'Show 02-registered.png. No unlock requested.' }
        'Practice card read*' { Set-LaunchStatus 'Practice card read - no unlock' 'Stop this scan and choose Test registered card for an owner test. For a delivery, show a fresh QR from Courier.' }
        'Waiting for parcel QR*' { Set-LaunchStatus 'Camera ready' 'In Courier, enter a registered tracking number. Show the new QR to the box camera. A valid scan opens the real box.' }
        'Camera tip*' { Set-LaunchStatus 'Scanning for a delivery QR' $line }
        'QR read*' { Set-LaunchStatus 'QR read' 'Checking the registered parcel and the box. Wait for unlock confirmation.' }
        'Accepted*' {
            $script:unlockUntil=[datetime]::UtcNow.AddSeconds(5)
            Set-LaunchStatus 'QR accepted - open the door now' 'The lock board confirmed the 5-second release. Put the parcel below the sensor and close the door.'
        }
        'QR refused*' { Set-LaunchStatus 'QR read - no unlock' $line }
        'Scan ended*' { Set-LaunchStatus 'QR scan ended' $line }
        '*No conclusive reply*' { Set-LaunchStatus 'Unlock not confirmed' 'Check the box and Courier page. No automatic retry was made.' }
    }
}
function Sync-CameraDemand {
    if ($script:mode -ne 'Live' -or !$script:announced -or $script:cameraStartProblem -or !$script:lastUsb.camera.port) { return }
    if ($script:cameraPoll -and $script:cameraPoll.IsCompleted) {
        $poll=$script:cameraPoll
        $script:cameraPoll=$null
        try { $id=($poll.GetAwaiter().GetResult() | ConvertFrom-Json).id } catch { return }
        if ($script:cardTest -and $id) {
            Stop-CameraScan
            Log 'Owner test cancelled because a delivery QR is waiting.'
        }
        if ($script:autoTicket -and $script:autoTicket -ne $id) {
            # Let the child print the verification result before releasing the port.
            if (!$script:cameraEndingAt) { $script:cameraEndingAt=[datetime]::UtcNow.AddSeconds(1) }
            if ([datetime]::UtcNow -lt $script:cameraEndingAt) { return }
            Stop-CameraScan
            Set-LaunchStatus 'QR scan ended' 'Check the Courier page for the result. Create a new delivery QR if the old one expired.'
            Log 'The delivery QR no longer needs the camera.'
        }
        if ($id -ne $script:suppressedTicket) { $script:suppressedTicket=$null }
        if ($id -cmatch '^[A-Za-z0-9_-]{32}$' -and $id -ne $script:suppressedTicket) {
            $script:suppressedTicket=$id
            if (!$jobs.ContainsKey('Camera')) { Start-CameraScan $id }
            $script:autoTicket=$id
        }
    }
    if (!$script:cameraPoll -and [datetime]::UtcNow -ge $script:nextCameraPoll) {
        $script:nextCameraPoll=[datetime]::UtcNow.AddMilliseconds(500)
        $script:cameraPoll=$cameraHttp.GetStringAsync("$browserUrl/api/courier/camera-demand")
    }
}
$testCard=Button 'Test registered card' 15 99 330 { In-Ui {
    if ($script:cardTest) {
        Stop-CameraScan
        Set-LaunchStatus 'Card test cancelled' 'No unlock requested.'
        Log 'Owner cancelled the card test.'
        return
    }
    if (!(Test-LiveControls) -or $script:cameraStartProblem -or $jobs.ContainsKey('Camera') -or
        $script:ownerRequest -or $script:ownerBusy -or [datetime]::UtcNow -lt $script:unlockUntil) { return }
    $script:ownerBusy=$true
    $server=$jobs.Server
    try {
        if (!(Confirm-ConsoleAccess)) { return }
        if ([Windows.Forms.MessageBox]::Show($form,'Allow one real 5-second unlock if the camera reads 02-registered.png within 30 seconds? Anyone holding a copy can trigger this test. Stay at the empty box and keep hands clear of the latch. No delivery will start.','Owner card test','YesNo','Warning','Button2') -ne 'Yes') { return }
        if (!(Test-LiveControls) -or $jobs.Server -ne $server -or !$script:ownerClient -or $jobs.ContainsKey('Camera')) { return }
        $waiting=$cameraHttp.GetStringAsync("$browserUrl/api/courier/camera-demand").GetAwaiter().GetResult() | ConvertFrom-Json
        if ($waiting.id) { throw 'Finish or cancel the current Courier QR before testing the card.' }
        Start-CameraScan -OwnerCardTest
    } finally { $script:ownerBusy=$false; Update-LauncherActions }
} } $liveCard
$scanner=Button 'Scan delivery QR' 15 48 158 { In-Ui {
    if ($script:mode -ne 'Live' -or !$script:announced -or !$script:lastUsb) { throw 'Start Live Box first.' }
    if ($script:cameraStartProblem) { throw 'Reconnect the box camera, then stop and start Live Box again.' }
    if ($jobs.ContainsKey('Camera')) {
        Stop-CameraScan; Log 'Camera stopped.'
        Set-LaunchStatus 'Camera stopped' 'A QR already submitted may still be processed. Check Courier before trying again.'
        return
    }
    if ([Windows.Forms.MessageBox]::Show($form,'Scan for up to 2 minutes? A current Courier QR can unlock the real door and start a real delivery. For 02-registered.png, cancel and choose Test registered card.','Scan for a delivery','OKCancel','Warning','Button2') -ne 'OK') { return }
    if (!(Test-LiveControls) -or $jobs.ContainsKey('Camera')) { return }
    $script:suppressedTicket=$null
    Start-CameraScan
} } $liveControls
$muteBox=Button 'Mute buzzer' 185 48 160 { In-Ui { Invoke-ConsoleOwnerAction 'mute' } } $liveControls
$unlockBox=Button 'Unlock for 5 seconds' 15 96 188 { In-Ui { Invoke-ConsoleOwnerAction 'unlock' } } $liveControls
$ownerSession=Button 'Owner sign-in' 215 96 130 { In-Ui {
    if ($script:ownerBusy -or $script:ownerRequest -or !(Test-LiveControls)) { return }
    $script:ownerBusy=$true
    try {
        if ($script:ownerClient) {
            Disconnect-ConsoleOwner
            Set-LaunchStatus 'Owner signed out' 'The door and buzzer buttons will ask you to sign in again.'
        } else { $null=Show-ConsoleOwnerLogin }
    } finally { $script:ownerBusy=$false; Update-LauncherActions }
} } $liveControls
function Stop-Run {
    Close-Child 'Distance'
    $script:distanceReading=$null
    Disconnect-ConsoleOwner
    $script:suppressedTicket=$null
    $script:startingLiveShare=$false
    $script:liveStartRequested=$false
    Stop-Share
    Close-Child 'USB'; Close-Child 'Seed'; Stop-CameraScan; Close-Child 'Server'
    $script:announced=$false; $script:mode=$null; $script:cameraPoll=$null; $script:readyPoll=$null
    $script:cameraStartProblem=$null
    Set-LaunchStatus 'Stopped' 'You can start the real box or a new rehearsal here.'
    Log 'Run stopped.'
}
$stop=Button 'Stop Demo' 580 302 177 { In-Ui { Stop-Run }; Update-LauncherActions }
$resident=Button 'Open Resident' 15 302 168 { In-Ui { Show-Url '/' } }
$courier=Button 'Open Courier' 195 302 168 { In-Ui { Show-Url '/courier' } }
$dbButton=Button 'Show database file' 265 193 224 { In-Ui {
    $dbMode=if($script:mode -eq 'Rehearsal'){'Rehearsal'}else{'Live'}
    $db=Get-Database $dbMode
    if (!(Test-Path -LiteralPath $db -PathType Leaf)) { throw "SQLite file not found: $db" }
    Log "$dbMode database: $db"
    Start-Process explorer.exe -ArgumentList ('/select,"' + $db + '"')
} } $tools
$report=Button 'Open demo guide' 17 239 224 { In-Ui { Start-Process notepad.exe -ArgumentList ('"' + (Join-Path $root 'docs\PARCEL_GUARDIAN_PRESENTATION.txt') + '"') } } $tools
$build=Button 'Build website' 265 239 224 { In-Ui {
    if ($jobs.ContainsKey('Server')) { throw 'Stop the demo before building the web app.' }
    $null=Start-Child 'Build' $nodeExe @('scripts/guardian-build-web.mjs') @{NO_COLOR='1';FORCE_COLOR='0'}
    Set-LaunchStatus 'Building the website' 'Wait for the build to finish before starting Live Box or a rehearsal.'
    Log 'Building the web app...'
} } $tools
function Start-HttpsShare {
    if ($script:mode -notin @('Live','Rehearsal') -or !$script:announced -or !$jobs.ContainsKey('Server')) {
        throw 'Start Live Box or Rehearsal and wait for the website to open before sharing.'
    }
    $shareArgs=@('--no-warnings','--experimental-sqlite','scripts/guardian-https-share.mjs',$script:mode)
    if ($script:mode -eq 'Rehearsal') {
        $shareArgs += $script:rehearsalId
    } else {
        if ($script:cameraStartProblem) { throw 'Reconnect the box camera, then stop and start Live Box again before sharing.' }
        $shareArgs += @($jobs.Server.Database,[string]$script:calibration.ownerResidentId)
    }
    Assert-PortFree 3010
    $null=Start-Child 'Share' $nodeExe $shareArgs
    $share.Text='Stop sharing'
    Set-LaunchStatus 'Getting the invitation link' 'You can use the website on this PC while the phone link is being prepared.'
    Log 'Starting HTTPS sharing. The invitation appears when the public page responds.'
}
$share=Button 'Share invitation' 375 302 190 { In-Ui {
    if ($jobs.ContainsKey('Share')) {
        Stop-Share
        Set-LaunchStatus 'Sharing stopped' 'You can still use Resident and Courier on this PC.'
        Log 'HTTPS sharing stopped.'
    } else {
        Start-HttpsShare
    }
} }
$share.Enabled=$false
$shareLink=Textbox '' 17 364 548
$shareLink.AccessibleName='Invitation link for phones'
$shareLink.ReadOnly=$true
$copyShare=Button 'Copy invitation link' 580 356 177 { In-Ui {
    [Windows.Forms.Clipboard]::SetText($shareLink.Text)
    Set-LaunchStatus 'Invitation link copied' 'Paste the link into a message for your Resident or Courier testers.'
    Log 'Invitation link copied.'
} }
$copyShare.Enabled=$false
function Stop-Share {
    Close-Child 'Share'
    $share.Text='Share invitation'
    $shareLink.Clear()
    $copyShare.Enabled=$false
}
$output=[Windows.Forms.TextBox]::new()
$output.Location=[Drawing.Point]::new(16,52); $output.Size=[Drawing.Size]::new(742,392)
$output.Anchor='Top,Bottom,Left,Right'; $output.Multiline=$true; $output.ReadOnly=$true
$output.ScrollBars='Vertical'; $output.WordWrap=$true; $output.BackColor=[Drawing.SystemColors]::Window
$output.Font=[Drawing.Font]::new('Consolas',9)
$output.AccessibleName='Technical activity log'
$null=Label 'Technical details about the website, USB checks and sharing.' 16 15 742 27 $activity
$activity.Controls.Add($output)
if (Test-Path -LiteralPath $settingsPath) { In-Ui {
    $script:calibration=Get-Content -LiteralPath $settingsPath -Raw | ConvertFrom-Json
    if ($script:calibration.emptyBaselineCm) { $baselineStatus.Text = 'Empty box reading is saved. Check it again if the sensor or the box moves.' }
    else { $baselineStatus.Text = 'Distance limits are saved. To replace them, check the USB and distance with the box empty.' }
} }
Log 'Ready to start a rehearsal or Live Box.'
function Update-LauncherActions {
    $running=$jobs.ContainsKey('Server')
    $checking=$jobs.ContainsKey('USB')
    $building=$jobs.ContainsKey('Build')
    $ready=$running -and $script:announced
    $watching=$jobs.ContainsKey('Distance')
    $canStart=!$running -and !$checking -and !$building -and !$watching
    $liveMode=($script:mode -eq 'Live' -and $running) -or ($checking -and $script:liveStartRequested)
    $practiceMode=$running -and $script:mode -eq 'Rehearsal'
    $practiceCard.Visible=!$liveMode
    $liveControls.Visible=$liveMode
    $liveCard.Visible=!$practiceMode
    $practiceCard.Left=if ($practiceMode) { 15 } else { 394 }
    $practiceCard.Width=if ($practiceMode) { 742 } else { 363 }
    $practiceTitle.Text=if ($practiceMode) { 'Practice mode' } else { 'Practice without the box' }
    $practiceHint.Width=if ($practiceMode) { 705 } else { 328 }
    $practiceHint.Text=if ($practiceMode) { 'Use Open Courier to try a registered or unregistered practice QR card. Both cards are for this practice session only.' }
        else { 'Try Resident and Courier here or share a practice link. No hardware is needed.' }
    $rehearse.Visible=!$practiceMode
    $modeHint.Text=if ($liveMode -and $script:localConsole) { 'This PC can open the real box without signing in. Lock your PC when you step away.' }
        elseif ($liveMode) { 'Live Box uses the real door. Only share the invitation with people you trust.' }
        elseif ($practiceMode) { 'Practice only. No real door will open. Stop practice to switch to Live Box.' }
        else { 'Start Live Box or Rehearsal, then use Share invitation to invite phone users.' }
    $liveTitle.Text=if ($liveMode) { 'Live Box' } else { 'Use the real box' }
    $liveHint.Text=if (!$liveMode) { 'Connect the lock board by USB. Connect the camera too when you want to accept deliveries.' }
        elseif (!$ready) { 'Checking USB connections and starting the website.' }
        elseif ($script:cameraStartProblem) { 'Camera unavailable. The owner can still unlock the box or mute the buzzer.' }
        else { 'Use 02-registered.png for a one-time owner test. For a real delivery, use a fresh Courier QR.' }
    $live.Visible=!$liveMode
    $live.Enabled=$canStart
    $rehearse.Enabled=$canStart
    $usb.Enabled=$canStart
    $build.Enabled=$canStart
    $save.Enabled=$canStart -and $script:lastUsb.devKit.protocol -eq 'PG1' -and @($script:lastUsb.devKit.emptyCandidateCm).Count -eq 24
    $distanceButton.Enabled=$canStart -or $watching
    $distanceButton.Text=if ($watching) { 'Stop distance check' } else { 'Show distance (cm)' }
    Update-DistanceDisplay $watching $liveMode $ready
    if ($watching) { $modeHint.Text='Reading the sensor only. Stop the distance check before starting Live Box.' }
    $stop.Enabled=$running -or $checking -or $watching
    $stop.Text=if ($watching) { 'Stop distance check' } elseif (!$running -and !$checking) { 'Stop Demo' } elseif (!$ready) { 'Cancel startup' }
        elseif ($liveMode) { 'Stop Live Box' } else { 'Stop practice' }
    $resident.Enabled=$ready
    $courier.Enabled=$ready -and !$script:cameraStartProblem
    $cameraAvailable=$courier.Enabled -and $script:mode -eq 'Live'
    $scanner.Enabled=$cameraAvailable -and !$script:cardTest
    $controlsReady=(Test-LiveControls) -and !$script:ownerBusy -and !$script:ownerRequest
    $testCard.Visible=$liveMode
    $testCard.Enabled=$cameraAvailable -and ($script:cardTest -or ($controlsReady -and !$jobs.ContainsKey('Camera') -and [datetime]::UtcNow -ge $script:unlockUntil))
    $testCard.Text=if ($script:cardTest) { 'Cancel card test (' + [Math]::Max(0,30-[int][Math]::Floor($script:cardTest.clock.Elapsed.TotalSeconds)) + 's)' } else { 'Test registered card' }
    $muteBox.Enabled=$controlsReady
    $unlockBox.Enabled=$controlsReady -and !$script:cardTest -and [datetime]::UtcNow -ge $script:unlockUntil
    if ($ready -and [datetime]::UtcNow -ge $script:unlockUntil -and $statusTitle.Text -like '* - open the door now') {
        if ($statusTitle.Text -like 'QR accepted*') {
            Set-LaunchStatus 'Opening window ended' 'If you opened the door, put the parcel inside and close it. Otherwise check Courier for the retry option.'
        } else {
            Set-LaunchStatus 'Opening window ended' 'Close the door when finished. Check that the latch caught.'
        }
    }
    $ownerSession.Visible= !$script:localConsole
    $unlockBox.Width=if ($script:localConsole) { 330 } else { 188 }
    $ownerSession.Enabled= !$script:localConsole -and $controlsReady -and !$script:cardTest
    $ownerSession.Text=if ($script:ownerClient) { 'Sign out' } else { 'Owner sign-in' }
    $share.Enabled=$cameraAvailable -or ($ready -and $script:mode -eq 'Rehearsal')
    $copyShare.Enabled=$share.Enabled -and $shareLink.TextLength -gt 0
    $shareLink.Enabled=$copyShare.Enabled
    $copyShare.Visible=$copyShare.Enabled
    $shareLink.Visible=$copyShare.Enabled
    $practiceQr.Visible=$ready -and $script:mode -eq 'Rehearsal'
}
function Test-WebsiteReady {
    if ($script:readyPoll -and $script:readyPoll.IsCompleted) {
        $poll=$script:readyPoll
        $script:readyPoll=$null
        try { if (($poll.GetAwaiter().GetResult() | ConvertFrom-Json).status -eq 'ready') { return $true } } catch { }
    }
    if (!$script:readyPoll -and [datetime]::UtcNow -ge $script:nextReadyPoll) {
        $script:nextReadyPoll=[datetime]::UtcNow.AddMilliseconds(500)
        $script:readyPoll=$cameraHttp.GetStringAsync("$browserUrl/ready")
    }
    return $false
}
function Show-DbPreview($dbMode,$path,$json) {
    $records=@(ConvertFrom-Json -InputObject $json | Where-Object { $null -ne $_ })
    $window=[Windows.Forms.Form]::new()
    $window.Text="$dbMode database | Read-only parcel records"
    $window.ClientSize=[Drawing.Size]::new(660,410)
    $window.StartPosition='CenterParent'
    $window.Font=$form.Font
    $window.ShowInTaskbar=$false
    $description=[Windows.Forms.Label]::new()
    $description.Dock='Top'
    $description.Height=58
    $description.Padding=[Windows.Forms.Padding]::new(10)
    $description.Text="$path" + [Environment]::NewLine + "$($records.Count) most recent rows shown (up to 200). To refresh, close and open again."
    $table=[Windows.Forms.DataGridView]::new()
    $table.Dock='Fill'; $table.ReadOnly=$true; $table.AllowUserToAddRows=$false
    $table.AllowUserToDeleteRows=$false; $table.AutoSizeColumnsMode='Fill'; $table.RowHeadersVisible=$false
    [void]$table.Columns.Add('tracking','Tracking number')
    [void]$table.Columns.Add('status','Parcel status')
    foreach ($record in $records) { [void]$table.Rows.Add([string]$record.trackingNumber,[string]$record.status) }
    $window.Controls.Add($table); $window.Controls.Add($description)
    $window.Add_FormClosed({ param($sender,$eventArgs) $sender.Dispose() })
    if ($UiSmokeTest) { $window.Opacity=0; $script:previewDisplayed=$true }
    $window.Show($form)
}
$timer=[Windows.Forms.Timer]::new()
$timer.Interval=250
$timer.Add_Tick({
    In-Ui {
        if ($script:cardTest -and $script:cardTest.clock.Elapsed.TotalSeconds -ge 30) {
            Stop-CameraScan
            Set-LaunchStatus 'Card test timed out' 'No unlock requested. Click Test registered card to try again.'
            Log 'Card test expired without an unlock request.'
        }
        foreach ($name in @($jobs.Keys)) {
            if (!$jobs.ContainsKey($name)) { continue }
            $job=$jobs[$name]
            Read-Child $job
            if ($name -notin @('USB','DB Preview')) {
                foreach ($line in $job.Lines) {
                    if ($name -in @('Server','Distance') -and $line.StartsWith('PG1 ')) {
                        Receive-DistanceReading $line
                        continue
                    }
                    if ($name -eq 'Share' -and $line -match '^GUARDIAN_SHARE_READY (https://[a-z0-9.-]+\.ts\.net/join#[A-Za-z0-9_-]{43})$') {
                        $shareLink.Text=$Matches[1]
                        $copyShare.Enabled=$true
                        Log 'HTTPS invitation ready. Copy the link for Resident and Courier testers.'
                        if ($script:mode -eq 'Rehearsal') {
                            Set-LaunchStatus 'Practice invitation ready' 'Copy the link for testers. This same link opens the real box website when you share Live Box.'
                        } else {
                            Set-LaunchStatus 'Live Box invitation ready' 'This link now opens the real box website, including for anyone who received it during practice.'
                        }
                        continue
                    }
                    Log "[$name] $line"
                    if ($name -eq 'Camera') {
                        if ($line -ceq 'Owner test card read') { Complete-OwnerCardTest $job }
                        else { Show-CameraFeedback $line }
                    }
                    if ($name -eq 'Server' -and $line -like 'Smart Parcel API listening on 127.0.0.1:*') { $job.SawReady=$true }
                }
                $job.Lines.Clear()
            }
            if ($job.Process.HasExited -and $null -eq $job.Output -and $null -eq $job.Error) {
                $code=$job.Process.ExitCode
                $lines=$job.Lines -join [Environment]::NewLine
                Close-Child $name
                if ($name -eq 'Distance') {
                    $script:distanceError=if ($code -eq 2) { 'Connect one lock board by USB, then try again.' }
                        else { 'Close Arduino Serial Monitor, check the lock board USB cable and try again.' }
                }
                if ($name -eq 'DB Preview') {
                    if ($code -ne 0) { Log 'Could not read the parcel table. Check that the correct database is initialized.' }
                    else { Show-DbPreview $job.DbMode $job.DbPath $lines }
                }
                if ($name -eq 'USB' -and $code -eq 0) {
                    $script:lastUsb=$lines | ConvertFrom-Json
                    $script:lastUsbAt=[datetime]::UtcNow
                    $d=$script:lastUsb.devKit; $cam=$script:lastUsb.camera
                    Log "DevKit $($d.port): $($d.protocol) | door $($d.door) $($d.status) $($d.error)"
                    if ($d.closedSampleCount -eq 24) { Log "24 closed readings: $($d.observedMinCm) to $($d.observedMaxCm) cm. Save only if the box is empty." }
                    if ($d.protocol -eq 'LEGACY') { Log 'Live mode blocked: upload the Parcel_Guardian_DevKit sketch first. Do not flash the camera.' }
                    Log "Camera $($cam.port): $($cam.status) $($cam.error)"
                    if ($script:liveStartRequested) {
                        $script:liveStartRequested=$false
                        try { Start-LiveBox } catch { $script:startingLiveShare=$false; throw }
                    } else {
                        $problem=Get-LockBoardStartProblem $script:lastUsb
                        $cameraProblem=Get-CameraStartProblem $cam
                        if ($problem) {
                            $baselineStatus.Text=$problem
                            Set-LaunchStatus 'The box could not connect' $problem
                        } elseif ($d.closedSampleCount -eq 24) {
                            $baselineStatus.Text='Distance readings are ready. Save the reading only if you checked with the box empty.'
                            if ($cameraProblem) {
                                Set-LaunchStatus 'Lock board connected' 'The camera has a problem. You can still save an empty box reading and start Live Box on this PC.'
                            } else {
                                Set-LaunchStatus 'USB check complete' 'Save the reading in Tools if the box was empty, or go to Start and start Live Box.'
                            }
                        } else {
                            $baselineStatus.Text='USB connected. To save a new reading, empty the box, close the lid and check again.'
                            Set-LaunchStatus 'USB connected' 'Readings were incomplete. Use Tools to check again if you need to save a new empty box reading.'
                        }
                    }
                } elseif ($name -eq 'USB') {
                    $script:startingLiveShare=$false
                    $script:liveStartRequested=$false
                    Set-LaunchStatus 'USB check could not finish' 'Check both USB connections and try again. Details are in Activity log.'
                    Log "USB check failed: $lines"
                }
                if ($name -eq 'Seed') {
                    if ($code -eq 0 -and $jobs.ContainsKey('Server')) {
                        $script:announced=$true
                        Set-LaunchStatus 'Rehearsal is ready' ("Practice sign-in: resident@parcel-guardian.test / PracticeOnly-2026!" + [Environment]::NewLine + 'Click Share invitation to practice on a phone. No real door will open.')
                        Log 'REHEARSAL ONLY - Sign in: resident@parcel-guardian.test | PracticeOnly-2026!'
                        Log 'Open Courier, then use Rehearsal QR to find both cards. Try unregistered first, then registered. No physical lock moves.'
                        Show-Url '/'
                    } elseif ($jobs.ContainsKey('Server')) {
                        Close-Child 'Server'
                        $script:mode=$null
                        Set-LaunchStatus 'Rehearsal could not start' 'Try Start Rehearsal again. See Activity log if it still cannot start.'
                        Log 'Rehearsal setup failed. Start Rehearsal again for a fresh run.'
                    }
                }
                if ($name -eq 'Server') {
                    Stop-Run
                    Set-LaunchStatus 'The website stopped' 'Try starting again. If it still stops, open Activity log for details.'
                }
                if ($name -eq 'Share') {
                    Stop-Share
                    Set-LaunchStatus 'The invitation could not stay online' 'The website is available on this PC. Check Tailscale, then click Share invitation again.'
                }
                if ($name -eq 'Build') {
                    if ($code -eq 0) { Set-LaunchStatus 'Website built' 'Return to Start and choose Start Live Box or Start Rehearsal.' }
                    else { Set-LaunchStatus 'Website build failed' 'Open Activity log for details before trying again.' }
                }
                if ($name -eq 'Camera') {
                    Stop-CameraScan
                    if ($code -ne 0) { Set-LaunchStatus 'Camera scan stopped' 'Check the camera USB and Activity log. Close other camera tools, then try scanning again.' }
                }
                if ($name -notin @('USB','DB Preview')) { Log "$name ended (exit $code)." }
            }
        }
        if (!$script:announced -and $jobs.ContainsKey('Server') -and [datetime]::UtcNow -gt $script:startDeadline) {
            Stop-Run
            Set-LaunchStatus 'The website did not start in time' 'Try starting again. Open Activity log if the problem continues.'
        }
        if (!$script:announced -and $jobs.ContainsKey('Server') -and $jobs.Server.SawReady -and
            ($script:mode -ne 'Rehearsal' -or !$script:rehearsalSeedStarted) -and (Test-WebsiteReady)) {
            if ($script:mode -eq 'Rehearsal') {
                if (!$script:rehearsalSeedStarted) {
                    $script:rehearsalSeedStarted=$true
                    $null=Start-Child 'Seed' $nodeExe @('scripts/guardian-rehearse.mjs',$script:rehearsalId,(Join-Path $script:rehearsalPath 'QR')) @{GUARDIAN_REHEARSAL_PORT=$webPort}
                }
            } else {
                $script:announced=$true
                if ($script:cameraStartProblem) {
                    Set-LaunchStatus 'Live Box is ready without the camera' 'You can still unlock or mute here. To restore deliveries and sharing, reconnect the camera and restart Live Box.'
                    Log 'Web app ready on this PC. Courier delivery and phone sharing are paused.'
                } else {
                    Set-LaunchStatus 'Live Box is ready' 'Choose Test registered card for the old sample QR. For a delivery, generate a new QR in Courier.'
                    Log 'Web app ready. Open either role using the buttons above.'
                }
                if ($script:startingLiveShare) {
                    $script:startingLiveShare=$false
                    Start-HttpsShare
                } else {
                    Show-Url '/'
                }
            }
        }
        Receive-ConsoleOwnerResult
        Sync-CameraDemand
    }
    Update-LauncherActions
})
if ($script:startingLiveShare -or ($StartLive -and !$UiSmokeTest)) {
    $form.Add_Shown({ In-Ui { Request-LiveStart }; Update-LauncherActions })
} elseif ($WatchDistance -and !$UiSmokeTest) {
    $form.Add_Shown({ $tabs.SelectedTab=$tools; In-Ui { Switch-DistanceMonitor } })
}
$form.Add_FormClosing({
    $timer.Stop()
    Disconnect-ConsoleOwner
    Stop-Share
    Close-Child 'Camera'
    Close-Child 'Server'
    foreach ($name in @($jobs.Keys)) { Close-Child $name }
})
if ($UiSmokeTest) {
    $form.Opacity=0
    $form.ShowInTaskbar=$false
    $script:previewDisplayed=$false
    $script:uiTestStage=0
    $script:uiTestOk=$false
    $watch=[Diagnostics.Stopwatch]::StartNew()
    $testTimer=[Windows.Forms.Timer]::new()
    $testTimer.Interval=300
    $testTimer.Add_Tick({
        try {
            switch ($script:uiTestStage) {
                0 {
                    if ($tabs.SelectedTab -ne $startPage -or !$live.Enabled -or !$rehearse.Enabled -or
                        $resident.Enabled -or $courier.Enabled -or $share.Enabled -or $stop.Enabled -or
                        $muteBox.Enabled -or $unlockBox.Enabled -or $scanner.Enabled) { throw 'Unexpected initial controls.' }
                    $live.PerformClick()
                    if ($statusDetail.Text -notlike '*Save empty box reading*' -or $jobs.Count -ne 0) { throw 'Missing setup did not produce an actionable message without starting Live Box.' }
                    $missing=[pscustomobject]@{
                        devKit=[pscustomobject]@{ status='NOT_UNIQUELY_IDENTIFIED'; count=0 }
                        camera=[pscustomobject]@{ status='NOT_UNIQUELY_IDENTIFIED'; count=0 }
                    }
                    if ((Get-LockBoardStartProblem $missing) -notlike '*lock board USB cable*') { throw 'Missing USB guidance was not specific.' }
                    $cameraFailure=[pscustomobject]@{
                        devKit=[pscustomobject]@{ protocol='PG1'; door='CLOSED' }
                        camera=[pscustomobject]@{ status='CAMERA_INIT_FAILED'; error='CAMERA_INIT_FAILED: 0x106' }
                    }
                    if ((Get-LockBoardStartProblem $cameraFailure) -or
                        (Get-CameraStartProblem $cameraFailure.camera) -notlike '*camera did not start*') { throw 'Camera failure must leave the lock board available.' }
                    $cameraFailure.camera.status='PORT_ACCESS_DENIED'
                    if ((Get-CameraStartProblem $cameraFailure.camera) -notlike '*any program using the box camera*') { throw 'Camera USB access failure was not specific.' }
                    $cameraFailure.camera.status='NOT_UNIQUELY_IDENTIFIED'
                    if ((Get-LockBoardStartProblem $cameraFailure) -or
                        (Get-CameraStartProblem $cameraFailure.camera) -notlike '*camera was not found*') { throw 'A missing camera must leave the lock board available.' }
                    $jobs['Distance']=$true
                    try {
                        Receive-DistanceReading 'PG1 772 1 OPEN DOOR_NOT_CLOSED OFF 3416'
                        Update-LauncherActions
                        if ($distanceTitle.Text -ne 'Distance: 58.58 cm' -or $distanceDetail.Text -notlike '*OPEN*OFF' -or
                            $live.Enabled -or $usb.Enabled -or !$distanceButton.Enabled) { throw 'Standalone distance display failed.' }
                    } finally { $jobs.Remove('Distance') }
                    try {
                        $jobs['Server']=$true
                        $script:mode='Live'
                        $script:announced=$true
                        Update-LauncherActions
                        if (!$muteBox.Enabled -or !$unlockBox.Enabled -or !$scanner.Enabled -or !$ownerSession.Enabled -or !$testCard.Enabled -or !$testCard.Visible -or
                            $practiceCard.Visible -or !$liveControls.Visible -or $practiceQr.Visible) {
                            throw 'Missing Live Box controls.'
                        }
                        if (!$liveDistance.Visible -or $liveHint.Visible -or $liveDistance.Text -ne 'Distance: 58.58 cm') { throw 'Live distance missing.' }
                        Receive-DistanceReading 'PG1 773 1 CLOSED NO_ECHO OFF 0'
                        Update-LauncherActions
                        if ($liveDistance.Text -ne 'Distance: No echo') { throw 'Zero must not display as 0 cm.' }
                        $script:distanceReading.at=[datetime]::UtcNow.AddSeconds(-2)
                        Update-LauncherActions
                        if ($liveDistance.Text -ne 'Distance: Waiting...') { throw 'Stale distance still displayed.' }
                        $script:localConsole=$true
                        Update-LauncherActions
                        if ($ownerSession.Visible -or $ownerSession.Enabled -or !$unlockBox.Enabled -or
                            !$muteBox.Enabled -or !$testCard.Enabled -or $unlockBox.Width -ne 330) {
                            throw 'Local console must hide sign-in and keep the confirmed controls available.'
                        }
                        $script:localConsole=$false
                        Update-LauncherActions
                        Show-CameraFeedback 'QR read. Checking the delivery with the website.'
                        if ($statusTitle.Text -ne 'QR read') { throw 'QR reading feedback missing.' }
                        Show-CameraFeedback 'QR refused - Use a fresh QR from Courier.'
                        if ($statusTitle.Text -notlike '*no unlock*') { throw 'QR rejection feedback missing.' }
                        Show-CameraFeedback 'Accepted; OPEN the unlocked door now'
                        if ($statusTitle.Text -notlike '*open the door now*') { throw 'QR acceptance feedback missing.' }
                        Update-LauncherActions
                        if ($unlockBox.Enabled -or !$muteBox.Enabled) { throw 'Unlock must stay disabled during the pulse.' }
                        $script:unlockUntil=[datetime]::MinValue
                        $script:cameraStartProblem=Get-CameraStartProblem $cameraFailure.camera
                        Update-LauncherActions
                        if (!$resident.Enabled -or !$stop.Enabled -or $courier.Enabled -or $scanner.Enabled -or $testCard.Enabled -or $share.Enabled -or
                            !$muteBox.Enabled -or !$unlockBox.Enabled) {
                            throw 'Live Box without the camera must keep Resident available and Courier and sharing paused.'
                        }
                    } finally {
                        $jobs.Remove('Server')
                        $script:mode=$null
                        $script:announced=$false
                        $script:cameraStartProblem=$null
                        Update-LauncherActions
                    }
                    $rehearse.PerformClick()
                    $script:uiTestStage=1
                }
                1 {
                    if ($script:announced) {
                        if (!$resident.Enabled -or !$courier.Enabled -or !$practiceQr.Visible -or
                            !$share.Enabled -or $copyShare.Enabled -or $scanner.Enabled -or $muteBox.Enabled -or $unlockBox.Enabled -or
                            !$practiceCard.Visible -or $liveControls.Visible -or $liveCard.Visible -or $testCard.Enabled) { throw 'Unexpected rehearsal controls.' }
                        $cardFolder=Join-Path $script:rehearsalPath 'QR'
                        $cards=@(Get-ChildItem -LiteralPath $cardFolder -Filter '*.png' -File | Select-Object -ExpandProperty Name)
                        if (($cards | Sort-Object) -join ',' -ne '01-unregistered.png,02-registered.png') { throw 'Expected exactly two automatic rehearsal cards.' }
                        $resident.PerformClick(); $courier.PerformClick()
                        $tabs.SelectedTab=$tools
                        $preview.PerformClick()
                        $tabs.SelectedTab=$startPage
                        $script:uiTestStage=2
                    }
                }
                2 {
                    if ($script:previewDisplayed) {
                        $stop.PerformClick()
                        Assert-PortFree $webPort
                        $unexpectedErrors=@($output.Lines | Where-Object { $_ -like 'Error:*' -and $_ -notlike '*Save empty box reading*' })
                        if ($unexpectedErrors.Count -or $jobs.Count -ne 0 -or $resident.Enabled -or $courier.Enabled -or !$live.Enabled) { throw $output.Text }
                        $script:uiTestOk=$true
                        $testTimer.Stop()
                        $form.Close()
                    }
                }
            }
            if ($watch.Elapsed.TotalSeconds -gt 45) { throw "GUI test timed out: $($output.Text)" }
        } catch {
            [Console]::Error.WriteLine($_.Exception.Message)
            $testTimer.Stop()
            $form.Close()
        }
    })
    $testTimer.Start()
}
Update-LauncherActions
$timer.Start()
try { [void]$form.ShowDialog() } finally { $cameraHttp.Dispose(); $timer.Dispose(); $form.Dispose() }

if ($UiSmokeTest) {
    $testTimer.Dispose()
    if (!$script:uiTestOk) { exit 1 }
    Write-Output 'GUI smoke OK: guided startup, camera fallback controls, real website readiness, isolated rehearsal, and shutdown.'
}
