@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0..\backend\scripts\test-guardian-telegram.ps1"
