$ErrorActionPreference='Stop'
$folder=Join-Path ([IO.Path]::GetTempPath()) ('pg-camera-test-'+[guid]::NewGuid().ToString('N'))
$null=[IO.Directory]::CreateDirectory($folder)
. (Join-Path $PSScriptRoot '..\..\hardware\ESP32_CAM_Camera_Test_Draft\Start-Guardian-Camera.ps1')
# Private fixture scope. No serial object and no network requests.
$camera=$null
$node=(Get-Command node.exe).Source
$decoder='scripts/decode-demo-qr-frame.ts'
$path=Join-Path $folder 'test-frame.png'
$TicketId=''
$script:step=0
$script:reviews=0
$script:ready=0
function Invoke-RestMethod {
  if ($script:cardMode) { throw 'Card test contacted the delivery service' }
  return @{id='a'*32}
}
function Invoke-WebRequest {
  if ($script:cardMode) { throw 'Card test tried to submit a delivery' }
  if ($args -contains 'http://127.0.0.1:3000/api/courier/camera-ready') {$script:ready++;return}
  if ($args -notcontains 'http://127.0.0.1:3000/api/courier/verify-qr') {throw 'Unexpected request'}
  $script:reviews++
  if ($script:reviews -eq 1) {
    $e=[Management.Automation.ErrorRecord]::new([Exception]::new('Test denial'),'Denied',[Management.Automation.ErrorCategory]::InvalidData,$null)
    $e.ErrorDetails=[Management.Automation.ErrorDetails]::new('{"error":{"code":"DELIVERY_QR_INVALID"}}')
    throw $e
  }
  return @{StatusCode=201;Content='{"session":{"accessToken":"synthetic"}}'}
}
function Read-CameraFrame {
  $script:step++
  if ($script:step -gt 3){throw 'Single scan did not stop'}
  $name=if ($script:step -eq 3){'valid.png'}else{'invalid.png'}
  if ($script:cardMode -and $script:step -eq 3) { $name='registered.png' }
  return @{Bytes=[IO.File]::ReadAllBytes((Join-Path $folder $name))}
}
Push-Location (Join-Path $PSScriptRoot '..')
try{
 $env:PG_TEST_FOLDER=$folder
 node.exe -e "const qr=require('qrcode'), p=require('path'); for(const [f,v] of [['invalid.png','PG-DEMO-UNKNOWN'],['registered.png','PG-DEMO-001'],['valid.png','PGD1_'+'a'.repeat(32)]]) qr.toFile(p.join(process.env.PG_TEST_FOLDER,f),v,{width:480})"
 if ($LASTEXITCODE) {throw 'QR fixture failed'}
 $result=(Invoke-GuardianCameraScan $camera $node $decoder $path $TicketId -SingleScan *>&1 |Out-String)
 $result
 if ($script:step -ne 3 -or $script:reviews -ne 2 -or $script:ready -ne 1 -or $result -notmatch 'Accepted' -or $result -notmatch 'QR refused' -or $result -match 'synthetic|PGD1_') {throw 'Unexpected camera feedback'}
 'PASS - simulated camera frames, local decoder and stubbed responses'
 $script:step=0
 $script:cardMode=$true
 $cardResult=(Invoke-GuardianCameraScan $camera $node $decoder $path '' -SingleScan -OwnerCardTest *>&1 |Out-String)
 if ($script:step -ne 3 -or ($cardResult -split 'Wrong test card').Count -ne 2 -or
     ($cardResult -split 'Owner test card read').Count -ne 2 -or $cardResult -match 'Accepted|PG-DEMO') { throw 'Unexpected card test response' }
 'PASS - unknown card ignored, duplicate suppressed, registered sample detected once, no delivery request'
}finally{Pop-Location}
