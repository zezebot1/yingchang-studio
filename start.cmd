@echo off
setlocal
cd /d "%~dp0"
where.exe node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js 22.13 or newer is required.
  pause
  exit /b 1
)
echo Open the local address printed below. Press Ctrl+C to stop the server.
node.exe server.cjs
if errorlevel 1 pause
