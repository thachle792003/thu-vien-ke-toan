@echo off
chcp 65001 >nul
echo Dang tao bieu tuong "Tai hoa don Cong thue" tren Desktop...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\TaoLoiTat.ps1"
echo.
pause
