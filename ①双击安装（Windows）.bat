@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem 找 Node.js：系统上有 20 版以上就用；没有就自动下载官方版（核对 SHA256，不用管理员权限）
set "NODE="
where node >nul 2>nul && node -e "process.exit(+process.versions.node.split('.')[0]>=20?0:1)" >nul 2>nul && set "NODE=node"
if not defined NODE if exist "%LOCALAPPDATA%\lumao-node\node.exe" set "NODE=%LOCALAPPDATA%\lumao-node\node.exe"
if defined NODE goto run
echo  Downloading Node.js / 正在下载 Node.js ...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0win-node.ps1"
if exist "%LOCALAPPDATA%\lumao-node\node.exe" set "NODE=%LOCALAPPDATA%\lumao-node\node.exe"
if not defined NODE goto nonode
:run
if not "%NODE%"=="node" set "LUMAO_NODE=%NODE%"
"%NODE%" install.mjs
pause
exit /b
:nonode
echo.
echo  Could not get Node.js. Install the LTS version: https://nodejs.org
echo  无法取得 Node.js，请手动安装 LTS 版
start "" https://nodejs.org/
pause
