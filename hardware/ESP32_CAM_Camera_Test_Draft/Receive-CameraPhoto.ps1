param(
    [string]$Port
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'CameraPort.ps1')
$Port = Resolve-CameraPort $Port
Write-Host "Camera port: $Port"

function Read-CameraLine {
    param([System.IO.Ports.SerialPort]$Serial)

    # Use single-byte reads so the JPEG bytes immediately after the header stay intact.
    $line = [System.Text.StringBuilder]::new()
    for ($index = 0; $index -lt 512; $index++) {
        $value = $Serial.ReadByte()
        if ($value -eq 10) {
            return $line.ToString().TrimEnd("`r")
        }
        [void]$line.Append([char]$value)
    }
    throw 'Camera serial response exceeded 512 bytes without a newline.'
}

$serial = [System.IO.Ports.SerialPort]::new($Port, 115200)
$serial.ReadTimeout = 700
$serial.WriteTimeout = 2000
try {
    Open-CameraSerialPort $serial
    $serial.DiscardInBuffer()

    $ready = $false
    $deadline = [System.Diagnostics.Stopwatch]::StartNew()
    $nextProbeMs = 0
    while ($deadline.Elapsed.TotalSeconds -lt 10) {
        if ($deadline.ElapsedMilliseconds -ge $nextProbeMs) {
            $serial.Write('?')
            $nextProbeMs = $deadline.ElapsedMilliseconds + 1500
        }
        try {
            $line = Read-CameraLine $serial
        } catch [System.TimeoutException] {
            continue
        }
        if ($line.StartsWith('CAMERA_INIT_FAILED:')) { throw $line }
        if ($line -eq 'SERIAL_CAMERA_READY') {
            $ready = $true
            break
        }
    }
    if (!$ready) { throw "The serial camera sketch did not respond on $Port." }

    $serial.ReadTimeout = 8000
    $serial.Write('C')
    $captureDiagnostics = [System.Collections.Generic.List[string]]::new()
    $deadline.Restart()
    do {
        $line = Read-CameraLine $serial
        if ($line -match '^(CAPTURE|CAMERA_INIT)_FAILED:') {
            foreach ($diagnostic in $captureDiagnostics) {
                Write-Output "Camera diagnostic: $diagnostic"
            }
            throw $line
        }
        if ($deadline.Elapsed.TotalSeconds -gt 12) { throw 'No JPEG header received.' }
        if ($line -notmatch '^JPEG (\d+) (\d+) (\d+)$') {
            $captureDiagnostics.Add($line)
        }
    } until ($line -match '^JPEG (\d+) (\d+) (\d+)$')
    $width = [int]$Matches[1]
    $height = [int]$Matches[2]
    $length = [int]$Matches[3]
    if ($length -lt 4 -or $length -gt 500000) { throw "Invalid JPEG size reported: $length." }

    $jpeg = [byte[]]::new($length)
    $received = 0
    $deadline.Restart()
    while ($received -lt $length) {
        if ($deadline.Elapsed.TotalSeconds -gt 55) { throw 'JPEG transfer timed out.' }
        $received += $serial.Read($jpeg, $received, $length - $received)
    }
} finally {
    $serial.Dispose()
}

if ($jpeg[0] -ne 0xff -or $jpeg[1] -ne 0xd8 -or
    $jpeg[$length - 2] -ne 0xff -or $jpeg[$length - 1] -ne 0xd9) {
    throw 'The received data is missing JPEG start or end markers.'
}

$timestamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$path = Join-Path $PSScriptRoot "esp32-cam-test-$timestamp.jpg"
$file = [System.IO.File]::Open($path, [System.IO.FileMode]::CreateNew)
try {
    $file.Write($jpeg, 0, $jpeg.Length)
} finally {
    $file.Dispose()
}
Write-Output "Captured ${width}x${height}, $length bytes."
Write-Output $path
