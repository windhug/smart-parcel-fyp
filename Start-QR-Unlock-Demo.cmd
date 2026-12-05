@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0hardware\ESP32_CAM_Camera_Test_Draft\Start-QR-Unlock-Demo.ps1" %*
set "result=%errorlevel%"
pause
exit /b %result%
