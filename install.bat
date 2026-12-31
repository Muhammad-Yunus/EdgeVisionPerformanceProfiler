@echo off
setlocal
title Edge Vision - Windows Installer
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
set EXIT_CODE=%ERRORLEVEL%
echo.
if not "%EXIT_CODE%"=="0" (
    echo [ERR] Installer berhenti dengan kode error %EXIT_CODE%.
)
pause
exit /b %EXIT_CODE%
