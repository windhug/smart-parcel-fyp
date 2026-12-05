param(
    [string]$CameraPort,
    [string]$DevKitPort = 'COM5',
    [switch]$FramingPreview
)

$ErrorActionPreference = 'Stop'
$script:demoPulseMs = 5000
. (Join-Path $PSScriptRoot 'CameraPort.ps1')
. (Join-Path $PSScriptRoot 'CameraQrSerial.ps1')

function Read-DevKitLine {
    param($Serial, [string]$Pattern, [int]$Seconds)

    $timer = [Diagnostics.Stopwatch]::StartNew()
    while ($timer.Elapsed.TotalSeconds -lt $Seconds) {
        try {
            $line = $Serial.ReadLine().TrimEnd("`r")
        } catch [TimeoutException] {
            continue
        }
        if ($line -cmatch $Pattern) { return $line }
    }
}

function Get-DevKitStatus {
    param($Serial)

    $Serial.Write('?')
    $line = Read-DevKitLine $Serial '^(?:QR_UNLOCK_DEMO_V[12]|PG_TIMING_V1)\b' 2
    if ($null -eq $line) { return }
    if ($line -cnotmatch "^QR_UNLOCK_DEMO_V2 pulse_ms=$script:demoPulseMs state=(READY|PULSE|USED|DOOR_NOT_CLOSED|NO_ECHO)$") {
        throw "The DevKit is running a different firmware version. Upload the standalone QR demo sketch. Board reply: $line"
    }
    return $Matches[1]
}

function Wait-DevKitReady {
    param($Serial)

    $probe = [Diagnostics.Stopwatch]::StartNew()
    do {
        $state = Get-DevKitStatus $Serial
    } while ($null -eq $state -and $probe.Elapsed.TotalSeconds -lt 8)
    if ($null -eq $state) {
        throw "The $script:demoPulseMs ms QR demo firmware did not respond on $($Serial.PortName). Upload the updated DevKit sketch and check the port."
    }

    $timer = [Diagnostics.Stopwatch]::StartNew()
    $previous = ''
    while ($timer.Elapsed.TotalSeconds -lt 200) {
        if ($state -ceq 'READY') { return }
        if ($state -ceq 'USED') { throw 'The single physical test for this boot is complete.' }
        if ($state -cne $previous) {
            switch ($state) {
                'PULSE' { Write-Host 'DevKit is finishing a relay pulse.' }
                'DOOR_NOT_CLOSED' { Write-Host 'Close the lid so the door sensor can confirm CLOSED.' }
                'NO_ECHO' { Write-Host 'Waiting for a valid ultrasonic echo.' }
            }
            $previous = $state
        }
        Start-Sleep -Milliseconds 1000
        $state = Get-DevKitStatus $Serial
        if ($null -eq $state) { throw 'Lost the DevKit status response before scanning.' }
    }
    throw "DevKit did not become ready. Last state: $state."
}

function Watch-QrFrames {
    param($Camera, [string]$NodePath, [string]$DecoderPath, [string]$ImagePath, [string]$PhotoDirectory, [switch]$Continuous)

    $hints = @{
        MOVE_CLOSER = 'Move the QR code a little closer.'
        MOVE_FARTHER = 'Move back a little so the whole QR code fits.'
        CENTER_QR = 'Center the QR code in front of the camera.'
        HOLD_STEADY = 'Hold steady or tilt the phone slightly to reduce glare.'
        GOOD_POSITION = 'Good position. The whole QR code fits.'
    }
    $lastStatus = ''
    $savedQrKeys = [Collections.Generic.HashSet[string]]::new()
    $framesWithoutRead = 0
    Write-Host 'Waiting for QR code' -ForegroundColor Cyan
    while ($true) {
        $frame = Read-CameraFrame $Camera
        [IO.File]::WriteAllBytes($ImagePath, $frame.Bytes)
        $decodeResult = & $NodePath --import tsx $DecoderPath $ImagePath
        if ($LASTEXITCODE -ne 0) { throw 'The local QR decoder failed.' }
        if ($decodeResult -isnot [string]) { throw 'Unexpected response from the local QR decoder.' }
        $inspection = $decodeResult | ConvertFrom-Json
        if ($inspection.status -cnotin @('QR_DETECTED', 'SEARCHING')) {
            throw 'Unexpected response from the local QR decoder.'
        }
        $readable = $inspection.status -ceq 'QR_DETECTED'
        $hint = [string]$inspection.hint
        if (!$hints.ContainsKey($hint) -and !($readable -and $hint -eq '')) {
            throw 'Unexpected framing hint from the local QR decoder.'
        }
        $newStatus = "$($inspection.status)/$hint"
        if ($lastStatus -cne $newStatus) {
            $label = if ($readable) { 'QR readable' } else { 'Still looking for a readable QR' }
            $parts = @($label)
            if ($null -ne $inspection.frameSpanPercent) {
                $parts += "QR spans $($inspection.frameSpanPercent)% of the view"
            }
            if ($hint) { $parts += $hints[$hint] }
            Write-Host ($parts -join ' | ') -ForegroundColor Cyan
            $lastStatus = $newStatus
        }
        if ($readable) {
            $qrKey = [string]$inspection.qrKey
            if ($qrKey -cnotmatch '^[a-f0-9]{64}$') { throw 'Unexpected QR key from the local decoder.' }
            $framesWithoutRead = 0
            if ($savedQrKeys.Add($qrKey)) {
                try {
                    [void][IO.Directory]::CreateDirectory($PhotoDirectory)
                    $timestamp = Get-Date -Format 'yyyy-MM-dd_HH-mm-ss-fff'
                    $suffix = [guid]::NewGuid().ToString('N').Substring(0, 8)
                    $savedPath = Join-Path $PhotoDirectory "qr-$timestamp-$suffix.jpg"
                    [IO.File]::WriteAllBytes($savedPath, $frame.Bytes)
                    Write-Host "Saved QR photo: $savedPath" -ForegroundColor Green
                } catch {
                    Write-Warning "Could not save the QR photo: $($_.Exception.Message)"
                }
            }
            if (!$Continuous) { return }
        } elseif ($savedQrKeys.Count -gt 0) {
            $framesWithoutRead++
            if ($framesWithoutRead -ge 3) { $savedQrKeys.Clear() }
        }
    }
}

function Invoke-DemoScan {
    param($Camera, $DevKit, [string]$NodePath, [string]$DecoderPath, [string]$ImagePath, [string]$PhotoDirectory)

    Watch-QrFrames $Camera $NodePath $DecoderPath $ImagePath $PhotoDirectory
    Write-Host 'QR code scanned' -ForegroundColor Green
    $state = Get-DevKitStatus $DevKit
    if ($state -cne 'READY') {
        $reason = if ($null -eq $state) { 'No DevKit status response' } else { $state }
        throw "Unlock blocked: $reason."
    }

    # A demo run has one write attempt, even when the serial result is uncertain.
    $DevKit.Write('u')
    Write-Host "Unlock command sent ($($DevKit.PortName), u)" -ForegroundColor Green
    $reply = Read-DevKitLine $DevKit '^(Relay output HIGH for \d+ ms\.|Unlock refused: .+\.)$' 3
    if ($reply -cne "Relay output HIGH for $script:demoPulseMs ms.") {
        if ($null -eq $reply) { throw 'No relay acknowledgement. Check the lock before starting another run.' }
        throw "Unexpected unlock response: $reply"
    }
    Write-Host $reply

    $offTimeoutSeconds = [int][Math]::Ceiling($script:demoPulseMs / 1000) + 3
    $reply = Read-DevKitLine $DevKit '^Relay output LOW\. Test pulse complete\.$' $offTimeoutSeconds
    if ($null -eq $reply) { throw 'No relay-off confirmation. Check the lock and disconnect 12 V if it stays energized.' }
    Write-Host $reply
    Write-Host 'Demo finished. One unlock command was sent.'
}

$camera = $null
$devkit = $null
$imagePath = Join-Path ([IO.Path]::GetTempPath()) ("qr-unlock-demo-" + [guid]::NewGuid() + ".jpg")
$photoDirectory = Join-Path $PSScriptRoot 'scan-success'
$backend = Join-Path $PSScriptRoot '..\..\backend'
$pushedLocation = $false

try {
    $CameraPort = Resolve-CameraPort $CameraPort
    $node = Get-Command node.exe -ErrorAction Stop
    Push-Location -LiteralPath $backend
    $pushedLocation = $true
    if (!(Test-Path -LiteralPath 'node_modules/tsx/package.json') -or
        !(Test-Path -LiteralPath 'node_modules/@zxing/library/package.json')) {
        throw 'Install the backend dependencies with pnpm.cmd -C backend install from the project root.'
    }
    $decoder = (Resolve-Path -LiteralPath 'scripts/decode-demo-qr-frame.ts').Path

    if ($FramingPreview) {
        Write-Host "QR framing practice | Camera: $CameraPort"
        Write-Host 'Move the QR closer and farther. Feedback continues after a successful read. Press Ctrl+C to stop.'
    } else {
        if ($CameraPort -eq $DevKitPort) { throw 'Camera and DevKit must use different COM ports.' }
        if ([IO.Ports.SerialPort]::GetPortNames() -notcontains $DevKitPort) {
            throw "DevKit port $DevKitPort is missing. Check the CP210x port in Device Manager."
        }
        Write-Host "Local QR unlock demo | Camera: $CameraPort | DevKit: $DevKitPort"
        Write-Host 'Keep QR codes out of view until the demo is ready.'

        $devkit = [IO.Ports.SerialPort]::new($DevKitPort, 115200)
        $devkit.ReadTimeout = 500
        $devkit.WriteTimeout = 2000
        try { $devkit.Open() }
        catch { throw "Could not open $DevKitPort. Close Arduino Serial Monitor and other processes using it. $($_.Exception.Message)" }
        Wait-DevKitReady $devkit
    }

    $camera = [IO.Ports.SerialPort]::new($CameraPort, 115200)
    $camera.ReadTimeout = 500
    $camera.WriteTimeout = 2000
    Open-CameraSerialPort $camera
    $camera.DiscardInBuffer()
    Wait-CameraReady $camera
    $camera.ReadTimeout = 1000
    Write-Host 'Checking the first camera frame.'
    [void](Read-CameraFrame $camera)

    if ($FramingPreview) {
        Watch-QrFrames $camera $node.Source $decoder $imagePath $photoDirectory -Continuous
    } else {
        Invoke-DemoScan $camera $devkit $node.Source $decoder $imagePath $photoDirectory
    }
} catch {
    Write-Host "QR unlock demo stopped: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
} finally {
    if ($null -ne $devkit) { $devkit.Dispose() }
    if ($null -ne $camera) { $camera.Dispose() }
    if ($pushedLocation) { Pop-Location }
    if (Test-Path -LiteralPath $imagePath) { Remove-Item -LiteralPath $imagePath }
}
