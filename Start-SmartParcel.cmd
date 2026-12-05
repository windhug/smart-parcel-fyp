@echo off
setlocal

set "ROOT=%~dp0"
set "BACKEND=%ROOT%backend"
set "FRONTEND=%ROOT%Smart Parcel Management System UI"
set "DEVICE_MOCK=true"
set "GUARDIAN_HARDWARE=0"
set "API_RUN=npm.cmd run dev"
if /i "%~1"=="-Hardware" (
  if not defined GUARDIAN_DEVKIT_PORT goto :hardwareConfigMissing
  if not defined GUARDIAN_PRESENT_MAX_CM goto :hardwareConfigMissing
  if not defined GUARDIAN_EMPTY_MIN_CM goto :hardwareConfigMissing
  if not defined GUARDIAN_EMPTY_MAX_CM goto :hardwareConfigMissing
  set "DEVICE_MOCK=false"
  set "GUARDIAN_HARDWARE=1"
  set "API_RUN=node.exe --import tsx src/server.ts"
) else (
  set "GUARDIAN_DEVKIT_PORT="
)

if not exist "%BACKEND%\package.json" (
  echo ERROR: backend\package.json was not found beside this script.
  exit /b 1
)
if not exist "%FRONTEND%\package.json" (
  echo ERROR: frontend package.json was not found in "Smart Parcel Management System UI".
  exit /b 1
)
where.exe npm.cmd >nul 2>&1
if errorlevel 1 (
  echo ERROR: npm.cmd is not on PATH. Install Node.js and reopen this terminal.
  exit /b 1
)
where.exe node.exe >nul 2>&1
if errorlevel 1 (
  echo ERROR: node.exe is not on PATH. Install Node.js and reopen this terminal.
  exit /b 1
)
if not exist "%BACKEND%\node_modules" (
  echo ERROR: backend dependencies are missing. Open a terminal in backend and run: pnpm.cmd install
  exit /b 1
)
if not exist "%FRONTEND%\node_modules" (
  echo ERROR: frontend dependencies are missing. Open a terminal in "Smart Parcel Management System UI" and run: pnpm.cmd install
  exit /b 1
)

call :checkPort 3000
if errorlevel 1 exit /b 1
call :checkPort 8443
if errorlevel 1 exit /b 1

if not exist "%BACKEND%\.env" (
  echo WARNING: backend\.env is missing. The backend uses its safe local defaults; copy backend\.env.example to backend\.env for setup.
)

echo Starting the development API on port 3000 and Vite on port 8443.
if "%DEVICE_MOCK%"=="true" (echo Mock device mode.) else (echo Physical Guardian mode. Mock events are disabled.)
echo Two server windows will open. Leave them open while using the application.

start "Smart Parcel API - port 3000" /D "%BACKEND%" cmd /k "set NODE_ENV=development&&set ENABLE_MOCK_DEVICE_EVENTS=%DEVICE_MOCK%&&set PORT=3000&&set HOST=127.0.0.1&&%API_RUN%"
if errorlevel 1 (
  echo ERROR: Could not open the backend server window.
  exit /b 1
)

start "Smart Parcel UI - port 8443" /D "%FRONTEND%" cmd /k "set PORT=8443&&node.exe node_modules/vite/bin/vite.js --host 127.0.0.1"
if errorlevel 1 (
  echo ERROR: Could not open the frontend server window. The backend window may already be running; stop it with Ctrl+C before retrying.
  exit /b 1
)

echo Both server windows were opened. Startup errors appear in those windows.
echo Stop each server by focusing its window and pressing Ctrl+C.
exit /b 0

:hardwareConfigMissing
echo ERROR: Set GUARDIAN_DEVKIT_PORT and the three measured distance bands first.
exit /b 1

:checkPort
netstat -ano -p tcp | findstr /C:":%~1 " | findstr /I "LISTENING" >nul
if errorlevel 1 exit /b 0
echo ERROR: TCP port %~1 already has a listening process.
echo No process was stopped. Identify the owner before retrying.
echo Run: Get-NetTCPConnection -LocalPort %~1 -State Listen ^| Select-Object LocalAddress,LocalPort,OwningProcess
exit /b 1
