@echo off
chcp 65001 >nul
cd /d "%~dp0"
node tools\install.mjs
echo.
echo 装完记得重启 Hana。
pause
