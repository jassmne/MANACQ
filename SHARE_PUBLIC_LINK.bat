@echo off
title CHMSU Lab System - Public Web Link
echo ============================================================
echo   CHMSU Laboratory System - Instant Public HTTPS Web Link
echo ============================================================
echo.
echo Starting local server and opening a public web URL...
echo Look for the https://....lhr.life link below!
echo Keep this window open while sharing the link.
echo.
start /b "" node server/index.js
timeout /t 2 /nobreak >nul
ssh -o StrictHostKeyChecking=no -o ServerAliveInterval=30 -R 80:127.0.0.1:4000 nokey@localhost.run
pause
