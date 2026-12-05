param(
    [string]$Port,
    [int]$Rounds = 10,
    [int]$ClearFramesToRearm = 3
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'CameraPort.ps1')
. (Join-Path $PSScriptRoot 'CameraQrSerial.ps1')
$Port = Resolve-CameraPort $Port
Write-Host "Camera port: $Port"
$Host.UI.RawUI.WindowTitle = 'ESP32-CAM Continuous QR Bench Test'

function Decode-Frame {
    param([string]$ImagePath, [string]$DecoderPath, [string]$NodePath)

    $start = [System.Diagnostics.ProcessStartInfo]::new()
    $start.FileName = $NodePath
    $start.Arguments = '"{0}" "{1}"' -f $DecoderPath, $ImagePath
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true

    $process = [System.Diagnostics.Process]::new()
    $process.StartInfo = $start
    [void]$process.Start()
    $stdout = $process.StandardOutput.ReadToEnd()
    $stderr = $process.StandardError.ReadToEnd()
    $process.WaitForExit()
    if ($process.ExitCode -ne 0) {
        throw "PC QR decoder failed: $stderr"
    }
    return ($stdout | ConvertFrom-Json)
}

function Show-TransientError {
    param([string]$Message, [int]$Attempt)

    if ($Attempt -eq 1 -or ($Attempt % 5) -eq 0) {
        Write-Host "Capture failed (attempt $Attempt): $Message" -ForegroundColor Yellow
        Write-Host 'Retrying. Press Ctrl+C to stop.' -ForegroundColor Yellow
    }
}

$serial = $null
$tempJpegPath = Join-Path $env:TEMP "esp32-cam-qr-$PID.jpg"
$decoderPath = Join-Path $PSScriptRoot 'Decode-QRFrame.cjs'
$nodeCommand = Get-Command 'node.exe' -ErrorAction SilentlyContinue

Write-Host 'Waiting for QR code' -ForegroundColor Cyan
Write-Host "Connecting to $Port. Keep only the camera and its USB base connected."

try {
    if ($Rounds -lt 1) { throw 'Rounds must be at least 1.' }
    if ($ClearFramesToRearm -lt 1) { throw 'ClearFramesToRearm must be at least 1.' }
    if ($null -eq $nodeCommand) { throw 'Node.js was not found in PATH.' }
    if (!(Test-Path -LiteralPath $decoderPath)) { throw "QR decoder helper is missing: $decoderPath" }

    $serial = [System.IO.Ports.SerialPort]::new($Port, 115200)
    $serial.ReadTimeout = 500
    $serial.WriteTimeout = 2000
    Open-CameraSerialPort $serial

    Wait-CameraReady $serial

    $serial.ReadTimeout = 1000
    Write-Host "Camera ready. Hold the demo QR code in front of the camera." -ForegroundColor Green
    Write-Host "Target: $Rounds scans. The scanner resets after $ClearFramesToRearm consecutive frames without a readable QR code."

    $completed = 0
    $lockedUntilRemoved = $false
    $clearFrameCount = 0
    $captureFailureCount = 0

    while ($completed -lt $Rounds) {
        try {
            $frame = Read-CameraFrame $serial
            $captureFailureCount = 0
            [System.IO.File]::WriteAllBytes($tempJpegPath, $frame.Bytes)
            $decoded = Decode-Frame $tempJpegPath $decoderPath $nodeCommand.Source
        } catch {
            $captureFailureCount++
            Show-TransientError $_.Exception.Message $captureFailureCount
            Start-Sleep -Milliseconds 300
            continue
        }

        if ($decoded.decoded) {
            $clearFrameCount = 0
            if (!$lockedUntilRemoved) {
                $completed++
                $lockedUntilRemoved = $true
                $payload = [string]$decoded.payload
                $payload = $payload -replace '[\x00-\x1F\x7F]', ' '
                Write-Host ''
                Write-Host 'QR code scanned' -ForegroundColor Green
                Write-Host "Scan $completed of $Rounds"
                Write-Host "Content: $payload" -ForegroundColor White
                Write-Host "Time: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"

                if ($completed -lt $Rounds) {
                    Write-Host 'Move the phone out of view. Show it again when the scanner says Waiting for QR code.' -ForegroundColor Cyan
                }
            }
        } elseif ($lockedUntilRemoved) {
            $clearFrameCount++
            if ($clearFrameCount -ge $ClearFramesToRearm) {
                $lockedUntilRemoved = $false
                $clearFrameCount = 0
                Write-Host 'Ready for the next scan. Show the QR code again.' -ForegroundColor DarkCyan
                Write-Host "Waiting for QR code ($completed/$Rounds)" -ForegroundColor Cyan
            }
        }
    }

    Write-Host ''
    Write-Host "Bench test complete: $Rounds of $Rounds scans." -ForegroundColor Green
} catch {
    Write-Host ''
    Write-Host "QR scanner stopped: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
} finally {
    if ($null -ne $serial) {
        if ($serial.IsOpen) { $serial.Close() }
        $serial.Dispose()
    }
    if (Test-Path -LiteralPath $tempJpegPath) {
        Remove-Item -LiteralPath $tempJpegPath -Force
    }
}
