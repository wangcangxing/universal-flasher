@echo off
chcp 65001 >nul
title 启动 Universal MCU Flasher
echo ===================================================
echo   正在启动 Universal MCU Flasher (多合一单片机烧录器)
echo ===================================================
cd /d "%~dp0"

if exist "node_modules\.bin\electron.cmd" (
    call "node_modules\.bin\electron.cmd" .
) else (
    echo [错误] 未找到 Electron 执行环境，请先运行 npm install
    pause
)
