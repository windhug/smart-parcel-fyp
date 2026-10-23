@echo off
setlocal

set "ROOT=%~dp0"
set "BACKEND=%ROOT%backend"
set "FRONTEND=%ROOT%Smart Parcel Management System UI"

if not exist "%BACKEND%\package.json" (
  echo ERROR: backend\package.json was not found beside this script.
  exit /b 1
)
if not exist "%FRONTEND%\package.json" (
  echo ERROR: frontend package.json was not found in "Smart Parcel Management System UI".
  exit /b 1
)
where.exe pnpm.cmd >nul 2>&1
if errorlevel 1 (
  echo ERROR: pnpm.cmd is not on PATH. Install the project-pinned pnpm version and reopen this terminal.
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
echo Mock device routes are enabled only in this development process.
echo Two server windows will open. Leave them open while using the application.

start "Smart Parcel API - port 3000" /D "%BACKEND%" cmd /k "set NODE_ENV=development&&set ENABLE_MOCK_DEVICE_EVENTS=true&&set PORT=3000&&set HOST=127.0.0.1&&pnpm.cmd run dev"
if errorlevel 1 (
  echo ERROR: Could not open the backend server window.
  exit /b 1
)

start "Smart Parcel UI - port 8443" /D "%FRONTEND%" cmd /k "set PORT=8443&&pnpm.cmd exec vite --host 127.0.0.1"
if errorlevel 1 (
  echo ERROR: Could not open the frontend server window. The backend window may already be running; stop it with Ctrl+C before retrying.
  exit /b 1
)

echo Both server windows were opened. Startup errors appear in those windows.
echo Stop each server by focusing its window and pressing Ctrl+C.
exit /b 0

:checkPort
netstat -ano -p tcp | findstr /C:":%~1 " | findstr /I "LISTENING" >nul
if errorlevel 1 exit /b 0
echo ERROR: TCP port %~1 already has a listening process.
echo No process was stopped. Identify the owner before retrying.
echo Run: Get-NetTCPConnection -LocalPort %~1 -State Listen ^| Select-Object LocalAddress,LocalPort,OwningProcess
exit /b 1
