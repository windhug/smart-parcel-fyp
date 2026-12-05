param([switch]$SmokeTest, [switch]$UiSmokeTest)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()

$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$backend = Join-Path $root 'backend'
$webRoot = Join-Path $root 'Smart Parcel Management System UI\dist'
$local = Join-Path $root '.guardian-local'
if ($UiSmokeTest) {
    $local=Join-Path ([IO.Path]::GetTempPath()) ('guardian-ui-smoke-' + [guid]::NewGuid().ToString('N'))
}
$settingsPath = Join-Path $local 'setup.json'
$browserUrl = 'http://127.0.0.1:3000'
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
        if ($name -ne 'Server' -or !$p.WaitForExit(2500)) {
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
    $result = @(& $nodeExe (Join-Path $PSScriptRoot 'guardian-db-path.mjs'))
    if ($LASTEXITCODE -or $result.Count -ne 1) { throw 'Could not resolve the local SQLite database.' }
    return [string]$result[0]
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
        throw "Port $port is already in use. Close the previous demo/server; no process was stopped."
    }
}
function Start-DemoServer([string]$mode,[string]$db,[string]$portName,[string[]]$limits,[string]$runId='', [string]$emptyBaseline='') {
    $syntheticRoot = [IO.Path]::GetFullPath((Join-Path $root '.guardian-local')) + [IO.Path]::DirectorySeparatorChar
    if ($mode -eq 'Live' -and [IO.Path]::GetFullPath($db).StartsWith($syntheticRoot,[StringComparison]::OrdinalIgnoreCase)) {
        throw 'Live Box cannot use a rehearsal database. Select the real SQLite database in backend\.env.'
    }
    Assert-PortFree 3000
    if (!(Test-Path -LiteralPath (Join-Path $webRoot 'index.html'))) { throw 'The web build is missing. Click Build web app and retry.' }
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
        $migrate = Start-Child 'Migration' $nodeExe @('node_modules/prisma/build/cli.js','migrate','deploy','--config','prisma7.config.ts') @{DATABASE_URL=$dbUrl;DOTENV_CONFIG_PATH=$dotenvPath}
        try {
            Wait-Child $migrate 35
            if ($migrate.Process.ExitCode -ne 0) { throw "Could not prepare the rehearsal database. $($migrate.Lines -join ' ')" }
        } finally { Close-Child 'Migration' }
    } elseif (!(Test-Path -LiteralPath $db -PathType Leaf)) {
        throw 'The live SQLite file does not exist. Live mode does not create or migrate it automatically.'
    }
    $isLive = $mode -eq 'Live'
    $vars = @{
        PORT='3000';HOST='127.0.0.1';NODE_ENV='development';DATABASE_URL=$dbUrl;
        GUARDIAN_WEB_ROOT=$webRoot;GUARDIAN_LAUNCHED='1';GUARDIAN_REHEARSAL_ID=$runId;
        GUARDIAN_HARDWARE=$(if($isLive){'1'}else{'0'});
        ENABLE_MOCK_DEVICE_EVENTS=$(if($isLive){'false'}else{'true'});
        GUARDIAN_DEVKIT_PORT=$portName;
        GUARDIAN_EMPTY_BASELINE_CM=$emptyBaseline;
        GUARDIAN_BOX_OWNER_ID=$(if($isLive){[string]$script:calibration.ownerResidentId}else{''});
        GUARDIAN_PRESENT_MAX_CM=$limits[0];GUARDIAN_EMPTY_MIN_CM=$limits[1];GUARDIAN_EMPTY_MAX_CM=$limits[2]
    }
    if (!$isLive) { $vars.TELEGRAM_BOT_TOKEN=''; $vars.DOTENV_CONFIG_PATH=$dotenvPath }
    return (Start-Child 'Server' $nodeExe @('--import','tsx','src/server.ts') $vars)
}

if ($SmokeTest) {
    if (!$nodeExe) { throw 'No Node.' }
    $work = Join-Path ([IO.Path]::GetTempPath()) ('guardian-launcher-smoke-' + [guid]::NewGuid().ToString('N'))
    try {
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
        $qr = Start-Child 'QR' $nodeExe @('scripts/guardian-rehearse.mjs',$runId,(Join-Path $work 'QR'),'exercise')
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
        Assert-PortFree 3000
    }
    exit 0
}

$form = [Windows.Forms.Form]::new()
$form.Text = 'Parcel Guardian | Presentation Console'
$form.ClientSize = [Drawing.Size]::new(820,646)
$form.MinimumSize = [Drawing.Size]::new(836,685)
$form.StartPosition = 'CenterScreen'
$form.Font = [Drawing.Font]::new('Segoe UI',10)
$form.BackColor = [Drawing.Color]::FromArgb(245,248,252)
function Label($caption,$x,$y,$w,$h) {
    $control = [Windows.Forms.Label]::new()
    $control.Text=$caption; $control.Location=[Drawing.Point]::new($x,$y); $control.Size=[Drawing.Size]::new($w,$h)
    $form.Controls.Add($control); return $control
}
function Textbox($value,$x,$y,$w) {
    $control = [Windows.Forms.TextBox]::new()
    $control.Text=$value; $control.Location=[Drawing.Point]::new($x,$y); $control.Width=$w
    $form.Controls.Add($control); return $control
}
function Button($caption,$x,$y,$w,$handler) {
    $control = [Windows.Forms.Button]::new()
    $control.Text=$caption; $control.Location=[Drawing.Point]::new($x,$y); $control.Size=[Drawing.Size]::new($w,33)
    $control.Add_Click($handler); $form.Controls.Add($control); return $control
}
function Log([string]$message) {
    if ($output.TextLength -gt 24000) { $output.Text = $output.Text.Substring($output.TextLength-16000) }
    $output.AppendText($message + [Environment]::NewLine)
}
function In-Ui([scriptblock]$action) { try { & $action } catch { Log ("Error: " + $_.Exception.Message) } }
function Show-Url([string]$path) {
    if (!$script:announced) { throw 'Start a demo and wait for Web app ready.' }
    if ($script:mode -eq 'Rehearsal' -and $path -eq '/courier') { $path='/courier?rehearsal=1' }
    if (!$UiSmokeTest) { Start-Process ($browserUrl+$path) }
}
$heading = Label 'Parcel Guardian' 20 13 750 42
$heading.Font=[Drawing.Font]::new('Segoe UI',22,[Drawing.FontStyle]::Bold)
$null=Label 'Rehearsal runs without boards in a separate database. Live Box requires a successful USB check and measured ranges.' 22 62 776 43
$usb=Button 'Check USB / distances' 22 112 190 { In-Ui {
    if ($jobs.ContainsKey('Server')) { throw 'Stop the demo before checking USB ports.' }
    $script:lastUsb=$null
    $null=Start-Child 'USB' $psExe @('-NoProfile','-ExecutionPolicy','Bypass','-File',(Join-Path $PSScriptRoot 'inspect-guardian-usb.ps1'))
    Log 'Reading USB status. No image capture, flash or unlock.'
} }
$preview=Button 'View parcel records' 218 112 186 { In-Ui {
    $dbMode=if($script:mode -eq 'Rehearsal'){'Rehearsal'}else{'Live'}
    $path=Get-Database $dbMode
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw "SQLite file not found: $path" }
    $job=Start-Child 'DB Preview' $nodeExe @('--no-warnings','--experimental-sqlite','scripts/guardian-db-preview.mjs',$path)
    $job | Add-Member -NotePropertyName DbMode -NotePropertyValue $dbMode
    $job | Add-Member -NotePropertyName DbPath -NotePropertyValue $path
} }
$firmware=Button 'Open DevKit sketch folder' 414 112 236 { In-Ui {
    Start-Process explorer.exe -ArgumentList ('"' + (Join-Path $root 'hardware\Parcel_Guardian_DevKit') + '"')
} }
$practiceQr=Button 'Rehearsal QR' 658 112 139 { In-Ui {
    if (!$script:rehearsalPath) { throw 'Start Rehearsal first.' }
    $qrFolder=Join-Path $script:rehearsalPath 'QR'
    if (!(Test-Path -LiteralPath (Join-Path $qrFolder '02-registered.png'))) { throw 'Wait for rehearsal QR cards to be prepared.' }
    Start-Process explorer.exe -ArgumentList ('"' + $qrFolder + '"')
} }
$baselineStatus=Label 'Close the empty box, run Check USB / distances, then save the empty reference.' 23 173 545 48
$save=Button 'Save empty reference' 586 184 211 { In-Ui {
    if ($jobs.ContainsKey('Server')) { throw 'Stop Live Box before changing its empty reference.' }
    $device = $script:lastUsb.devKit
    $samples = @($device.emptyCandidateCm)
    if ($device.protocol -ne 'PG1' -or $samples.Count -ne 24) {
        throw 'Close the empty box and run Check USB / distances again before saving.'
    }
    if (@($samples | Where-Object { $_ -le 3.5 -or $_ -gt 400 }).Count) { throw 'The empty box echoes are outside the supported range.' }
    [void][IO.Directory]::CreateDirectory($local)
    $script:calibration = [pscustomobject]@{emptyBaselineCm=$samples;ownerResidentId=$script:calibration.ownerResidentId}
    $script:calibration | ConvertTo-Json | Set-Content -LiteralPath $settingsPath -Encoding UTF8
    $baselineStatus.Text = 'Empty reference saved from 24 readings. Recheck if the sensor or box moves.'
    Log 'Empty reference saved on this PC.'
} }
$rehearse=Button 'Start Rehearsal' 22 235 186 { In-Ui {
    if ($jobs.ContainsKey('Server') -or $jobs.ContainsKey('USB') -or $jobs.ContainsKey('Build')) { throw 'Wait for the current operation or stop the previous demo.' }
    $script:rehearsalId=[guid]::NewGuid().ToString('N')
    $script:rehearsalPath=Join-Path (Join-Path $local 'rehearsals') $script:rehearsalId
    $script:rehearsalSeedStarted=$false
    $null=Start-DemoServer 'Rehearsal' (Get-Database 'Rehearsal') '' @('','','') $script:rehearsalId
    $script:mode='Rehearsal'; $script:announced=$false
    Log 'Starting rehearsal. No physical commands or Telegram messages.'
} }
$live=Button 'Start Live Box' 218 235 186 { In-Ui {
    if ($jobs.ContainsKey('Server') -or $jobs.ContainsKey('USB') -or $jobs.ContainsKey('Build')) { throw 'Wait for the current operation or stop the previous demo.' }
    if (!$script:lastUsb -or ([datetime]::UtcNow-$script:lastUsbAt).TotalMinutes -gt 10 -or $script:lastUsb.devKit.protocol -ne 'PG1' -or $script:lastUsb.camera.status -ne 'SERIAL_CAMERA_READY') {
        throw 'Run Check USB. Live Box needs PG1 DevKit firmware and a ready camera.'
    }
    if (!$script:calibration) { throw 'Use Check USB / distances and save the empty reference first.' }
    $limits = @('','','')
    $emptyBaseline = ''
    if ($script:calibration.emptyBaselineCm) {
        $emptyBaseline = ConvertTo-Json -InputObject @($script:calibration.emptyBaselineCm) -Compress
    } else {
        $limits = @(Get-Calibration @($script:calibration.presentMax,$script:calibration.emptyMin,$script:calibration.emptyMax))
    }
    $null=Start-DemoServer 'Live' (Get-Database 'Live') $script:lastUsb.devKit.port $limits -emptyBaseline $emptyBaseline
    $script:mode='Live'; $script:announced=$false
    Log 'Starting Live Box. Camera is still off. Check that the Resident page shows a ready box before scanning.'
} }
$scanner=Button 'Start Camera' 414 235 186 { In-Ui {
    if ($script:mode -ne 'Live' -or !$script:announced -or !$script:lastUsb) { throw 'Start Live Box first.' }
    if ($jobs.ContainsKey('Camera')) {
        Close-Child 'Camera'; $scanner.Text='Start Camera'; Log 'Camera stopped.'
        return
    }
    if ([Windows.Forms.MessageBox]::Show('The box camera will now scan continuously. A registered, eligible QR can request a real unlock. Keep QR cards away until you are ready.','Start hardware camera','OKCancel','Warning') -ne 'OK') { return }
    $script:cameraFrame = Join-Path ([IO.Path]::GetTempPath()) ('guardian-camera-' + [guid]::NewGuid() + '.jpg')
    $null=Start-Child 'Camera' $psExe @('-NoProfile','-ExecutionPolicy','Bypass','-File',(Join-Path $root 'hardware\ESP32_CAM_Camera_Test_Draft\Start-Guardian-Camera.ps1'),'-CameraPort',$script:lastUsb.camera.port,'-FramePath',$script:cameraFrame)
    $scanner.Text='Stop Camera'; Log 'Starting camera. Present the unregistered card first.'
} }
$stop=Button 'Stop Demo' 610 235 187 { In-Ui {
    Close-Child 'Seed'; Close-Child 'Camera'; Close-Child 'Server'
    $script:announced=$false; $script:mode=$null; $scanner.Text='Start Camera'
    Log 'Demo stopped. If using the live box, check that its door is closed.'
} }
$resident=Button 'Open Resident' 22 279 186 { In-Ui { Show-Url '/' } }
$courier=Button 'Open Courier' 218 279 186 { In-Ui { Show-Url '/courier' } }
$dbButton=Button 'Show database file' 414 279 186 { In-Ui {
    $dbMode=if($script:mode -eq 'Rehearsal'){'Rehearsal'}else{'Live'}
    $db=Get-Database $dbMode
    if (!(Test-Path -LiteralPath $db -PathType Leaf)) { throw "SQLite file not found: $db" }
    Log "$dbMode database: $db"
    Start-Process explorer.exe -ArgumentList ('/select,"' + $db + '"')
} }
$report=Button 'Open demo guide' 610 279 187 { In-Ui { Start-Process notepad.exe -ArgumentList ('"' + (Join-Path $root 'docs\PARCEL_GUARDIAN_PRESENTATION.txt') + '"') } }
$null=Label 'Registered QR ID' 22 332 150 25
$tracking=Textbox 'PG-DEMO-001' 171 330 221
$qrButton=Button 'Make QR cards' 414 324 186 { In-Ui {
    $destination=Join-Path $local ('qr-' + [guid]::NewGuid().ToString('N').Substring(0,8))
    $job=Start-Child 'QR' $nodeExe @('scripts/guardian-demo-qr.mjs',$destination,$tracking.Text.Trim())
    $job | Add-Member -NotePropertyName Destination -NotePropertyValue $destination
} }
$build=Button 'Build web app' 610 324 187 { In-Ui {
    if ($jobs.ContainsKey('Server')) { throw 'Stop the demo before building the web app.' }
    $null=Start-Child 'Build' $nodeExe @('scripts/guardian-build-web.mjs')
    Log 'Building the web app...'
} }
$output=[Windows.Forms.TextBox]::new()
$output.Location=[Drawing.Point]::new(22,371); $output.Size=[Drawing.Size]::new(775,250)
$output.Anchor='Top,Bottom,Left,Right'; $output.Multiline=$true; $output.ReadOnly=$true
$output.ScrollBars='Vertical'; $output.WordWrap=$true; $output.BackColor=[Drawing.Color]::White
$form.Controls.Add($output)
if (Test-Path -LiteralPath $settingsPath) { In-Ui {
    $script:calibration=Get-Content -LiteralPath $settingsPath -Raw | ConvertFrom-Json
    if ($script:calibration.emptyBaselineCm) { $baselineStatus.Text = 'Saved empty reference is ready. Recheck if the sensor or box moves.' }
    else { $baselineStatus.Text = 'Manual limits are saved. Use Check USB / distances to record an empty-box reference.' }
} }
Log 'Choose Start Rehearsal to practice, or Check USB / distances to prepare the physical demo.'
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
        foreach ($name in @($jobs.Keys)) {
            if (!$jobs.ContainsKey($name)) { continue }
            $job=$jobs[$name]
            Read-Child $job
            if ($name -notin @('USB','DB Preview')) {
                foreach ($line in $job.Lines) {
                    Log "[$name] $line"
                    if ($name -eq 'Server' -and $line -like 'Smart Parcel API listening on 127.0.0.1:*') { $job.SawReady=$true }
                }
                $job.Lines.Clear()
            }
            if ($job.Process.HasExited -and $null -eq $job.Output -and $null -eq $job.Error) {
                $code=$job.Process.ExitCode
                $lines=$job.Lines -join [Environment]::NewLine
                if ($name -eq 'QR') { $qrFolder=$job.Destination }
                Close-Child $name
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
                } elseif ($name -eq 'USB') { Log "USB check failed: $lines" }
                if ($name -eq 'Seed') {
                    if ($code -eq 0 -and $jobs.ContainsKey('Server')) {
                        $script:announced=$true
                        Log 'REHEARSAL ONLY - Sign in: resident@parcel-guardian.test | PracticeOnly-2026!'
                        Log 'Open Courier, then use Rehearsal QR to find both cards. Try unregistered first, then registered. No physical lock moves.'
                        Show-Url '/'
                    } elseif ($jobs.ContainsKey('Server')) {
                        Close-Child 'Server'
                        $script:mode=$null
                        Log 'Rehearsal setup failed. Start Rehearsal again for a fresh run.'
                    }
                }
                if ($name -eq 'Server') { Close-Child 'Seed'; Close-Child 'Camera'; $script:announced=$false; $script:mode=$null; $scanner.Text='Start Camera' }
                if ($name -eq 'Camera') { $scanner.Text='Start Camera' }
                if ($name -eq 'QR' -and $code -eq 0) { Start-Process explorer.exe -ArgumentList ('"' + $qrFolder + '"') }
                if ($name -notin @('USB','DB Preview')) { Log "$name ended (exit $code)." }
            }
        }
        if (!$script:announced -and $jobs.ContainsKey('Server') -and $jobs.Server.SawReady) {
            if ($script:mode -eq 'Rehearsal') {
                if (!$script:rehearsalSeedStarted) {
                    $script:rehearsalSeedStarted=$true
                    $null=Start-Child 'Seed' $nodeExe @('scripts/guardian-rehearse.mjs',$script:rehearsalId,(Join-Path $script:rehearsalPath 'QR'))
                }
            } else {
                $script:announced=$true
                Log 'Web app ready. Open either role using the buttons above.'
                Show-Url '/'
            }
        }
    }
})
$form.Add_FormClosing({
    $timer.Stop()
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
                0 { $rehearse.PerformClick(); $script:uiTestStage=1 }
                1 { if ($script:announced) { $resident.PerformClick(); $courier.PerformClick(); $preview.PerformClick(); $script:uiTestStage=2 } }
                2 {
                    if ($script:previewDisplayed) {
                        $stop.PerformClick()
                        Assert-PortFree 3000
                        if ($output.Text -match 'Error:' -or $jobs.Count -ne 0) { throw $output.Text }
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
$timer.Start()
try { [void]$form.ShowDialog() } finally { $timer.Dispose(); $form.Dispose() }

if ($UiSmokeTest) {
    $testTimer.Dispose()
    if (!$script:uiTestOk) { exit 1 }
    Write-Output 'GUI smoke OK: Windows button handlers started/stopped rehearsal, opened both roles, and displayed the read-only DB view.'
}
