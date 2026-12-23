@echo off
setlocal
for %%I in ("%~dp0..\backend\scripts\test-guardian-telegram.ps1") do set "setupScript=%%~fI"
if not exist "%setupScript%" (
  echo Telegram setup is missing. Extract the full project ZIP and run this file from the tools folder.
  exit /b 1
)
if /i "%~1"=="--self-test" (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File "%setupScript%" -SelfTest
  exit /b
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File "%setupScript%"
exit /b %errorlevel%
