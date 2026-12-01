@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "NODE=node"
if exist "%LOCALAPPDATA%\lumao-node\node.exe" set "NODE=%LOCALAPPDATA%\lumao-node\node.exe"
"%NODE%" uninstall.mjs & (if exist "%LOCALAPPDATA%\lumao-node\node.exe" (ping -n 3 127.0.0.1 >nul & rmdir /s /q "%LOCALAPPDATA%\lumao-node")) & pause
