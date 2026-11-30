@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "NODE=node"
if exist "%LOCALAPPDATA%\lumao-node\node.exe" set "NODE=%LOCALAPPDATA%\lumao-node\node.exe"
"%NODE%" uninstall.mjs & pause
