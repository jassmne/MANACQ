@echo off
cd /d "%~dp0"
title CHMSU Laboratory Inventory & Borrowing System
echo ============================================================
echo   CHMSU Laboratory Inventory ^& Borrowing Management System
echo ============================================================
echo.
echo Starting server on http://localhost:4000 ...
echo Keep this window open while using the system (or use OPEN_CHMSU_SYSTEM.vbs for silent mode).
echo.
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:4000"
node server\index.js
pause
