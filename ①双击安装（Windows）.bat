@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto nonode
node install.mjs
pause
exit /b
:nonode
echo.
echo  Need Node.js - LTS version: https://nodejs.org
echo  需要先安装 Node.js - LTS 版
start "" https://nodejs.org/
pause
