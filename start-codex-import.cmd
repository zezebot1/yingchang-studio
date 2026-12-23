@echo off
setlocal
cd /d "%~dp0"
if not defined YING_CODEX_BIN for /f "usebackq delims=" %%i in (`powershell.exe -NoProfile -NonInteractive -Command "$pkg=Get-AppxPackage -Name OpenAI.Codex; if ($pkg) {Join-Path $pkg.InstallLocation 'app\resources\codex.exe'}"`) do set "YING_CODEX_BIN=%%i"
node.exe codex-bridge.cjs
if errorlevel 1 pause
