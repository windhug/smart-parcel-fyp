@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Receive-CameraPhoto.ps1" %*
set "result=%errorlevel%"
pause
exit /b %result%
