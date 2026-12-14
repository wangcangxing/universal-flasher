@echo off
chcp 65001 >nul
title 启动 Universal MCU Flasher
cd /d "%~dp0"

if exist "node_modules\electron\dist\electron.exe" (
    start "" "node_modules\electron\dist\electron.exe" .
    exit /b 0
)

if exist "node_modules\.bin\electron.cmd" (
    start "" "node_modules\.bin\electron.cmd" .
    exit /b 0
)

echo [提示] 未找到 Electron 运行环境，正在尝试通过 npm install 安装依赖...
call npm install
if errorlevel 1 (
    echo [错误] 依赖安装失败，请检查 Node.js / npm 环境。
    pause
    exit /b 1
)

if exist "node_modules\electron\dist\electron.exe" (
    start "" "node_modules\electron\dist\electron.exe" .
) else (
    call npm start
)