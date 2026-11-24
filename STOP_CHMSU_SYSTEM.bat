@echo off
title Stop CHMSU Lab System
echo Stopping CHMSU Laboratory System background server...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":4000 " ^| findstr "LISTENING"') do taskkill /F /PID %%a >nul 2>&1
echo Done! Server on port 4000 has been stopped.
timeout /t 2 /nobreak >nul
