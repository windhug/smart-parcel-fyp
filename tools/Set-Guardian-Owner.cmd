@echo off
setlocal
node.exe --no-warnings --experimental-sqlite "%~dp0..\backend\scripts\guardian-set-owner.mjs"
set "result=%errorlevel%"
pause
exit /b %result%
