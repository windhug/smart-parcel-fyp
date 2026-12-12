param([string]$CameraPort, [string]$FramePath, [string]$TicketId)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'CameraPort.ps1')
. (Join-Path $PSScriptRoot 'CameraQrSerial.ps1')
$backend = Join-Path $PSScriptRoot '..\..\backend'
$decoder = Join-Path $backend 'scripts\decode-demo-qr-frame.ts'
$path = if ($FramePath) { $FramePath } else { Join-Path ([IO.Path]::GetTempPath()) ("guardian-qr-" + [guid]::NewGuid() + ".jpg") }
$camera = $null
$inBackend = $false
try {
    $mode = Invoke-RestMethod -Uri 'http://127.0.0.1:3000/api/courier/device-mode' -TimeoutSec 3
    if ($mode.mode -ne 'DEVICE') { throw 'Start the backend in physical Guardian mode before opening the camera.' }
    $cameraPort = Resolve-CameraPort $CameraPort
    $node = (Get-Command node.exe).Source
    Push-Location -LiteralPath $backend
    $inBackend = $true
    $camera = [IO.Ports.SerialPort]::new($cameraPort, 115200)
    $camera.ReadTimeout = 1000
    $camera.WriteTimeout = 2000
    Open-CameraSerialPort $camera
    $camera.DiscardInBuffer()
    Wait-CameraReady $camera
    if ($TicketId) {
        $null = Invoke-WebRequest -UseBasicParsing -Method Post -ContentType 'application/json' -TimeoutSec 3 `
            -Uri 'http://127.0.0.1:3000/api/courier/camera-ready' -Body (@{id=$TicketId} | ConvertTo-Json -Compress)
    }
    $lastKey = ''
    $token = ''
    $lastProgress = ''
    $misses = 0
    Write-Host 'Waiting for parcel QR. This console only sends camera frames to the local backend.'
    while ($true) {
        $frame = Read-CameraFrame $camera
        if ($token) {
            try {
                $delivery = Invoke-RestMethod -Method Get -Uri 'http://127.0.0.1:3000/api/courier/session' -Headers @{'x-access-session-token'=$token} -TimeoutSec 3
                if ($delivery.status -eq 'COMPLETED' -and $delivery.parcelStatus -eq 'READY_FOR_COLLECTION') {
                    Write-Host 'Delivery recorded: READY_FOR_COLLECTION.' -ForegroundColor Green
                    $token = ''
                } elseif ($delivery.status -ne 'ACTIVE') {
                    Write-Warning 'Delivery ended without a confirmed deposit. Check the Resident parcel status and the box.'
                    $token = ''
                } else {
                    $phase = if ($delivery.doorClosed) { 'Door closed; checking distances and relay output.' } elseif ($delivery.doorOpened) { 'Door open; place the parcel below the sensor and close the door.' } else { '' }
                    if ($phase -and $phase -ne $lastProgress) { Write-Host $phase; $lastProgress = $phase }
                }
            } catch {
                Write-Warning 'Could not confirm delivery progress. Check the Resident page; this console will not retry the unlock.'
                $token = ''
            }
        }
        [IO.File]::WriteAllBytes($path, $frame.Bytes)
        $json = & $node --import tsx $decoder $path
        if ($LASTEXITCODE -ne 0) { throw 'Local QR frame inspection failed.' }
        $inspection = $json | ConvertFrom-Json
        if ($inspection.status -cne 'QR_DETECTED') {
            $misses++
            if ($misses -ge 3) { $lastKey = '' }
            continue
        }
        $misses = 0
        $key = [string]$inspection.qrKey
        if ($key -cnotmatch '^[a-f0-9]{64}$') { throw 'Unexpected QR key.' }
        if ($key -ceq $lastKey) { continue }
        $lastKey = $key
        try {
            $response = Invoke-WebRequest -UseBasicParsing -Method Post -Uri 'http://127.0.0.1:3000/api/courier/verify-qr' -ContentType 'image/jpeg' -Headers @{'x-guardian-camera'='1'} -InFile $path -TimeoutSec 8
            if ([int]$response.StatusCode -ne 201) { throw 'Unexpected verification response.' }
            $token = [string](($response.Content | ConvertFrom-Json).session.accessToken)
            $lastProgress = ''
            Write-Host 'Accepted; OPEN the unlocked door now (5-second pulse), put the parcel below the sensor, then close the door.' -ForegroundColor Green
        } catch {
            $code = $null
            try { $code = ($_.ErrorDetails.Message | ConvertFrom-Json).error.code } catch { }
            if (!$code -and $_.Exception.Response -is [Net.HttpWebResponse]) {
                try {
                    $reader = [IO.StreamReader]::new($_.Exception.Response.GetResponseStream())
                    try { $code = ($reader.ReadToEnd() | ConvertFrom-Json).error.code }
                    finally { $reader.Dispose() }
                } catch { }
            }
            if ($code -and $code -notin @('UNLOCK_FAILED','INTERNAL_ERROR')) {
                $message = switch ($code) {
                    'PARCEL_NOT_FOUND' { 'Unregistered parcel QR. The lock was not activated.' }
                    'PARCEL_NOT_ELIGIBLE' { 'This parcel cannot be delivered. No new unlock.' }
                    'DELIVERY_ALREADY_COMPLETED' { 'This parcel was already delivered. No new unlock.' }
                    'BOX_NOT_READY' { 'The lock is not ready. Check the box status before presenting the QR again.' }
                    'BOX_OCCUPIED' { 'The box already contains a parcel. No new unlock.' }
                    'BOX_AWAITING_COLLECTION' { 'A parcel is awaiting Resident collection. No new unlock.' }
                    'ACCESS_SESSION_ACTIVE' { 'An access session is already active. No new unlock.' }
                    'BOX_STATE_UNKNOWN' { 'The box state is unconfirmed. No new unlock; check the Resident device status.' }
                    default { "No new unlock authorized ($code)." }
                }
                Write-Host $message -ForegroundColor Yellow
            }
            else { Write-Warning 'No conclusive reply; no automatic retry. Check the box and parcel status before presenting again.' }
        }
    }
} finally {
    if ($camera) { $camera.Dispose() }
    if ($inBackend) { Pop-Location }
    if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path }
}
