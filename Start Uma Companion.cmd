@echo off
setlocal
cd /d "%~dp0"
if not defined UMA_NODE if exist ".uma-local\node-path.txt" set /p UMA_NODE=<".uma-local\node-path.txt"
if not defined UMA_NODE (
  where node.exe >nul 2>nul
  if not errorlevel 1 set "UMA_NODE=node.exe"
)
if not defined UMA_NODE (
  echo Install Node.js 24 LTS from https://nodejs.org/ and reopen this launcher.
  pause
  exit /b 1
)
"%UMA_NODE%" server.mjs --open
if errorlevel 1 pause
