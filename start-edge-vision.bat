@echo off
title Edge Vision - Performance Profiler (Windows + WSL2 Bridge)
cd /d "%~dp0"
set NODE_ENV=production
echo Menjalankan Edge Vision Performance Profiler di Windows...
echo Backend akan otomatis memanggil WSL2 (Ubuntu-22.04) untuk SDK/TPU/TDL, dan Windows SSH untuk Milk-V Duo S.
echo Buka browser di: http://localhost:3000
echo Tekan Ctrl+C untuk berhenti.
echo.
start "" "http://localhost:3000"
call npm start
pause
