@echo off
setlocal
if /i "%~1"=="--smoke" (
  powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0backend\scripts\guardian-launcher.ps1" -SmokeTest
  exit /b
)
if /i "%~1"=="--gui-smoke" (
  powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0backend\scripts\guardian-launcher.ps1" -UiSmokeTest
  exit /b
)
if /i "%~1"=="--live-share" (
  start "" powershell.exe -NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0backend\scripts\guardian-launcher.ps1" -StartLiveShare
  exit /b
)
start "" powershell.exe -NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0backend\scripts\guardian-launcher.ps1"
