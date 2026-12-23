param([ValidateRange(0,120)][int]$WaitSeconds = 0, [switch]$ListOnly, [switch]$ConnectionOnly, [int]$WatchDistanceForPanel = 0)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '..\..\hardware\ESP32_CAM_Camera_Test_Draft\CameraQrSerial.ps1')

function Find-GuardianPorts {
    $present = @([IO.Ports.SerialPort]::GetPortNames())
    $rows = @(Get-CimInstance Win32_PnPEntity -Filter "Name LIKE '%(COM%)'" | ForEach-Object {
        if ($_.PNPDeviceID -like 'USB\*' -and $_.Name -match '\((COM[1-9][0-9]*)\)') {
            $port = $Matches[1]
            if ($present -contains $port) {
                [pscustomobject]@{ Name = $_.Name; Port = $port }
            }
        }
    })
    $devkit = @($rows | Where-Object Name -Match 'CP210[0-9Xx]')
    $camera = @($rows | Where-Object Name -Match 'CH340')
    [pscustomobject]@{ DevKit = $devkit; Camera = $camera }
}

function Read-DevKitPassive([string]$Port) {
    $serial = [IO.Ports.SerialPort]::new($Port, 115200)
    $serial.ReadTimeout = 350
    try {
        $serial.Open()
        $serial.DiscardInBuffer()
        $clock = [Diagnostics.Stopwatch]::StartNew()
        $samples = [Collections.Generic.List[double]]::new()
        $protocol = $null
        $lastClosed = $false
        $priorSeq = -1L
        $priorOpenings = -1L
        $door = 'UNKNOWN'
        while ($WatchDistanceForPanel -or ($clock.Elapsed.TotalSeconds -lt 22 -and $samples.Count -lt 24)) {
            if ($WatchDistanceForPanel -and $panel.HasExited) { return }
            try { $line = $serial.ReadLine().TrimEnd([char]13) } catch [TimeoutException] { continue }
            $distance = $null
            $currentProtocol = $null
            if ($line -cmatch '^PG1 (\d{1,10}) (\d{1,10}) (CLOSED|OPEN|UNKNOWN) ([A-Z_]+) (ON|OFF) (\d{1,5})\s*$') {
                $currentProtocol = 'PG1'
                if ($WatchDistanceForPanel) {
                    [Console]::WriteLine($line.Trim())
                    continue
                }
                $seq = [long]$Matches[1]
                $openings = [long]$Matches[2]
                $door = $Matches[3]
                if ($protocol -eq 'PG1' -and $seq -eq $priorSeq) { continue }
                if ($seq -ne $priorSeq+1 -or $openings -ne $priorOpenings) { $samples.Clear() }
                $priorSeq = $seq
                $priorOpenings = $openings
                if ($ConnectionOnly) { return @{ port=$Port; protocol=$currentProtocol; door=$door } }
                if ($door -eq 'CLOSED' -and $Matches[4] -ne 'PULSE') {
                    $distance = ([double]$Matches[6])*0.0343/2
                }
            } elseif ($line -cmatch '^Door: (CLOSED|OPEN) \| Distance: ([0-9]+(?:\.[0-9]+)? cm|No echo)\s*$') {
                $currentProtocol = 'LEGACY'
                $door = $Matches[1]
                if ($ConnectionOnly) { return @{ port=$Port; protocol=$currentProtocol; door=$door } }
                if ($door -eq 'CLOSED' -and $Matches[2] -ne 'No echo') {
                    $distance = [double]::Parse($Matches[2].Split(' ')[0],[Globalization.CultureInfo]::InvariantCulture)
                }
            } else { continue }
            if ($protocol -ne $currentProtocol -or !$lastClosed) { $samples.Clear() }
            $protocol = $currentProtocol
            $lastClosed = $door -eq 'CLOSED'
            if ($null -ne $distance -and $distance -ge 2 -and $distance -le 400) { $samples.Add($distance) }
            else { $samples.Clear() }
        }
        if (!$protocol) { throw 'No recognized door/range telemetry; the board may be in bootloader mode or on another sketch.' }
        $result = [ordered]@{ port=$Port; protocol=$protocol; door=$door; closedSampleCount=$samples.Count }
        if ($samples.Count -eq 24) {
            $stats = $samples | Measure-Object -Minimum -Maximum
            $result['observedMinCm'] = [Math]::Round($stats.Minimum,2)
            $result['observedMaxCm'] = [Math]::Round($stats.Maximum,2)
            $result['emptyCandidateCm'] = @($samples | ForEach-Object { [Math]::Round($_,2) })
        }
        return $result
    } finally { $serial.Dispose() }
}

function Test-CameraHandshake([string]$Port) {
    $camera = [IO.Ports.SerialPort]::new($Port, 115200)
    $camera.ReadTimeout = 500
    $camera.WriteTimeout = 1000
    try {
        $camera.Open()
        $camera.DiscardInBuffer()
        Wait-CameraReady $camera # '?' status probe only. Never captures an image.
        return @{ port=$Port; status='SERIAL_CAMERA_READY' }
    } finally { $camera.Dispose() }
}

function Describe-PortFailure([string]$Port,[Exception]$Failure) {
    $cause = $Failure.GetBaseException()
    $status = if ($cause.Message -like 'CAMERA_INIT_FAILED:*') { 'CAMERA_INIT_FAILED' }
        elseif ($cause -is [UnauthorizedAccessException]) { 'PORT_ACCESS_DENIED' }
        else { 'NO_RESPONSE' }
    return @{ port=$Port; status=$status; error=$cause.Message }
}

$clock = [Diagnostics.Stopwatch]::StartNew()
do {
    $detected = Find-GuardianPorts
    if ($detected.DevKit.Count -eq 1 -and $detected.Camera.Count -eq 1) { break }
    if ($clock.Elapsed.TotalSeconds -ge $WaitSeconds) { break }
    Start-Sleep -Seconds 3
} while ($true)

if ($ListOnly) {
    $detected | ConvertTo-Json -Depth 4
    exit 0
}

if ($WatchDistanceForPanel) {
    if ($detected.DevKit.Count -ne 1) { exit 2 }
    try {
        $panel = [Diagnostics.Process]::GetProcessById($WatchDistanceForPanel)
        Read-DevKitPassive $detected.DevKit[0].Port
    } catch { exit 3 }
    exit 0
}

$result = [ordered]@{}
if ($detected.DevKit.Count -eq 1) {
    try { $result['devKit'] = Read-DevKitPassive $detected.DevKit[0].Port }
    catch { $result['devKit'] = Describe-PortFailure $detected.DevKit[0].Port $_.Exception }
} else {
    $result['devKit'] = @{ status='NOT_UNIQUELY_IDENTIFIED'; count=$detected.DevKit.Count }
}
if ($detected.Camera.Count -eq 1) {
    try { $result['camera'] = Test-CameraHandshake $detected.Camera[0].Port }
    catch { $result['camera'] = Describe-PortFailure $detected.Camera[0].Port $_.Exception }
} else {
    $result['camera'] = @{ status='NOT_UNIQUELY_IDENTIFIED'; count=$detected.Camera.Count }
}
$result | ConvertTo-Json -Depth 4
