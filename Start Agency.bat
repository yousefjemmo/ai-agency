@echo off
REM Double-click to start your AI agency (Docker Desktop must be installed).
cd /d "%~dp0"
docker info >nul 2>&1
if not errorlevel 1 goto dockerready
echo Starting Docker Desktop (this can take a minute)...
start "" "C:\Program Files\Docker\Docker\Docker Desktop.exe"
:waitdocker
timeout /t 5 /nobreak >nul
docker info >nul 2>&1
if errorlevel 1 goto waitdocker
:dockerready
echo Starting the agency...
docker compose up -d
if errorlevel 1 goto failed
echo Opening the dashboard...
timeout /t 5 /nobreak >nul
start "" http://localhost:3000
exit /b 0
:failed
echo.
echo Something went wrong. Send the message above to Claude.
pause
exit /b 1
