param([string]$CameraPort, [string]$FramePath, [string]$TicketId, [switch]$SingleScan, [switch]$OwnerCardTest)
# The scan loop can run against a frame fixture without opening a serial port.
function Invoke-GuardianCameraScan($camera, $node, $decoder, $path, $TicketId, [switch]$SingleScan, [switch]$OwnerCardTest) {
    if ($OwnerCardTest -and ($TicketId -or !$SingleScan)) { throw 'A card test needs a separate one-time scan.' }
    # Match the existing sample by its decoded bytes. Never send a test card to the delivery API.
    $hash=[Security.Cryptography.SHA256]::Create()
    try { $sampleKey=[BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes('PG-DEMO-001'))).Replace('-','').ToLowerInvariant() }
    finally { $hash.Dispose() }
    if ($TicketId) {
        $null = Invoke-WebRequest -UseBasicParsing -Method Post -ContentType 'application/json' -TimeoutSec 3 `
            -Uri 'http://127.0.0.1:3000/api/courier/camera-ready' -Body (@{id=$TicketId} | ConvertTo-Json -Compress)
    }
    $lastKey = ''
    $token = ''
    $lastProgress = ''
    $misses = 0
    $lastHint = ''
    $scanClock = [Diagnostics.Stopwatch]::StartNew()
    if ($OwnerCardTest) { Write-Host 'Owner test ready - show 02-registered.png to the camera.' }
    else { Write-Host 'Waiting for parcel QR. This console only sends camera frames to the local backend.' }
    while ($true) {
        if ($OwnerCardTest -and $scanClock.Elapsed.TotalSeconds -ge 30) {
            Write-Host 'Scan ended - the card test timed out. No unlock requested.'
            break
        }
        if ($SingleScan -and $scanClock.Elapsed.TotalSeconds -ge 120) {
            Write-Host 'Scan ended after 2 minutes. Check Courier and create a new delivery QR if needed.'
            break
        }
        if ($SingleScan -and !$OwnerCardTest -and !$TicketId) {
            # The console may have opened the camera before the phone requested a QR.
            $waiting = Invoke-RestMethod -Uri 'http://127.0.0.1:3000/api/courier/camera-demand' -TimeoutSec 3
            if ($waiting.id -cmatch '^[A-Za-z0-9_-]{32}$') {
                $TicketId = $waiting.id
                $null = Invoke-WebRequest -UseBasicParsing -Method Post -ContentType 'application/json' -TimeoutSec 3 -Uri 'http://127.0.0.1:3000/api/courier/camera-ready' -Body (@{id=$TicketId} | ConvertTo-Json -Compress)
            }
        }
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
            if ($SingleScan -and $misses -ge 3 -and $inspection.hint -ne $lastHint) {
                $lastHint = $inspection.hint
                $tip = switch ($lastHint) {
                    'MOVE_CLOSER' { 'Move the QR closer.' }
                    'MOVE_FARTHER' { 'Move the QR farther away.' }
                    'HOLD_STEADY' { 'Hold the phone steady and reduce glare.' }
                    default { 'Center the entire QR in front of the camera.' }
                }
                Write-Host "Camera tip - $tip"
            }
            continue
        }
        $misses = 0
        $key = [string]$inspection.qrKey
        if ($key -cnotmatch '^[a-f0-9]{64}$') { throw 'Unexpected QR key.' }
        if ($key -ceq $lastKey) { continue }
        $lastKey = $key
        if ($OwnerCardTest) {
            if ($key -cne $sampleKey) {
                Write-Host 'Wrong test card - QR read. Use 02-registered.png.'
                continue
            }
            if ($scanClock.Elapsed.TotalSeconds -lt 30) { Write-Host 'Owner test card read' }
            else { Write-Host 'Scan ended - the card test timed out. No unlock requested.' }
            break
        }
        if ($SingleScan -and $key -ceq $sampleKey) {
            Write-Host 'Practice card read - use Test registered card for an owner test or show a new Courier QR for delivery.'
            continue
        }
        if ($SingleScan -and $scanClock.Elapsed.TotalSeconds -ge 120) {
            Write-Host 'Scan ended before verification. Start a new scan.'
            break
        }
        Write-Host 'QR read. Checking the delivery with the website.'
        try {
            $response = Invoke-WebRequest -UseBasicParsing -Method Post -Uri 'http://127.0.0.1:3000/api/courier/verify-qr' -ContentType 'image/jpeg' -Headers @{'x-guardian-camera'='1'} -InFile $path -TimeoutSec 8
            if ([int]$response.StatusCode -ne 201) { throw 'Unexpected verification response.' }
            $token = [string](($response.Content | ConvertFrom-Json).session.accessToken)
            $lastProgress = ''
            Write-Host 'Accepted; OPEN the unlocked door now (5-second pulse), put the parcel below the sensor, then close the door.' -ForegroundColor Green
            if ($SingleScan) { break }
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
                    'DELIVERY_QR_INVALID' { 'Use a fresh QR from Courier. Practice cards, tracking numbers and expired or used codes cannot open this box.' }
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
                Write-Host "QR refused - $message" -ForegroundColor Yellow
            }
            else {
                Write-Warning 'No conclusive reply. No automatic retry. Check the box and parcel status before presenting again.'
                if ($SingleScan) { break }
            }
        }
    }
}

if ($MyInvocation.InvocationName -eq '.') { return }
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
    Invoke-GuardianCameraScan $camera $node $decoder $path $TicketId -SingleScan:$SingleScan -OwnerCardTest:$OwnerCardTest
} finally {
    if ($camera) { $camera.Dispose() }
    if ($inBackend) { Pop-Location }
    if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path }
}
