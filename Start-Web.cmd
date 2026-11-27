@echo off
cd /d "%~dp0"
if not exist "node_modules\electron\dist\electron.exe" (
  echo Restoring Electron runtime...
  node node_modules\electron\install.js
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
set "ELECTRON_RUN_AS_NODE="
start "GemBot Fast Harness Preview" "node_modules\electron\dist\electron.exe" "desktop\dev-preview.cjs"
