@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 撸毛助手 一键安装
REM 带参数或设了 LUMAO_NONINTERACTIVE（AI 帮忙执行）→ 不停下来等按键
set "NI="
if not "%~1"=="" set "NI=1"
if defined LUMAO_NONINTERACTIVE set "NI=1"
echo.
echo ==============================================
echo   撸毛助手 一键安装
echo   官方 GitHub：github.com/nancyc0813-maker/airdrop-farmer
echo ==============================================
echo.

REM ---- 1. Node.js（没有就用 winget 自动装官方版；跟罗宾猫雷达同做法，不下载脚本、不用解封锁）----
where node >nul 2>nul
if errorlevel 1 (
  echo [1/2] 没有找到 Node.js，正在用 winget 安装官方版...
  winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
  set "PATH=%PATH%;%ProgramFiles%\nodejs;%APPDATA%\npm"
)
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js 已安装。请【关掉这个窗口，再重新双击 一键安装.bat】继续。
  echo 如果安装失败，请到 https://nodejs.org 下载 LTS 版手动安装后再执行一次。
  if not defined NI pause
  exit /b 1
)
REM 自动任务（外挂沙盒）需要 Node 22 以上
node -e "process.exit(+process.versions.node.split('.')[0]>=22?0:1)"
if errorlevel 1 (
  echo 你的 Node.js 版本太旧，撸毛助手需要 22 以上，正在用 winget 更新...
  winget upgrade -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
  echo 更新完请【关掉这个窗口，再重新双击 一键安装.bat】；更新失败请到 https://nodejs.org 下载 LTS 版（22 以上）后再执行一次。
  if not defined NI pause
  exit /b 1
)
echo [1/2] Node.js 已就绪

REM ---- 2. 安装并启动 ----
echo [2/2] 安装中（第一次会下载桌面视窗元件，约 1～3 分钟）...
node install.mjs %*
if errorlevel 1 (
  echo.
  echo 安装没有完成，请检查网络后再执行一次；需要帮助可把上面的讯息截图回报。
  if not defined NI pause
  exit /b 1
)
echo.
echo ==============================================
echo   安装完成，桌面会出现「撸毛助手」图示，已经打开了
echo   第一次打开：所有筛选与自动任务预设关闭，自己开、自己填
echo   官方 GitHub：github.com/nancyc0813-maker/airdrop-farmer
echo ==============================================
if not defined NI pause
