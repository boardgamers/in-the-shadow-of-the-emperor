@echo off
rem Double-click to play. Extra arguments (e.g. -Build, -Port 4000) are passed through.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0play.ps1" %*
pause
