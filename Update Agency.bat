@echo off
REM Double-click to download the newest version and restart. Your data is kept.
cd /d "%~dp0"
git pull
if errorlevel 1 (
  echo Could not download the update. Send the message above to Claude.
  pause
  exit /b 1
)
docker compose up -d --build
echo Updated. Opening the dashboard...
timeout /t 5 /nobreak >nul
start "" http://localhost:3000
