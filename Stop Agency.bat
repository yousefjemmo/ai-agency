@echo off
REM Double-click to stop your AI agency. Your data is kept.
cd /d "%~dp0"
docker compose down
echo The agency is stopped. Your data is safe.
timeout /t 4 >nul
