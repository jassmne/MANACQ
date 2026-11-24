@echo off
cd /d "%~dp0"
title Enable CHMSU Lab System Auto-Start
echo ============================================================
echo   CHMSU Lab System - Enable Automatic Background Startup
echo ============================================================
echo.
set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "VBS_PATH=%~dp0START_SERVER_ONLY.vbs"

> "%VBS_PATH%" (
  echo Set shell = CreateObject("WScript.Shell"^)
  echo shell.CurrentDirectory = "%~dp0"
  echo shell.Run "cmd /c cd /d ""%~dp0"" && node server\index.js", 0, False
)

powershell -NoProfile -Command "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('%STARTUP%\CHMSU_Lab_Server.lnk'); $s.TargetPath = '%VBS_PATH%'; $s.WorkingDirectory = '%~dp0'; $s.Save()"

echo Starting server right now...
wscript "%VBS_PATH%"
timeout /t 2 /nobreak >nul
start "" "%~dp0index.html"
echo.
echo SUCCESS! From now on, whenever your PC starts, the CHMSU server runs
echo automatically in the background, and double-clicking index.html will
echo ALWAYS open the system immediately!
echo.
pause
