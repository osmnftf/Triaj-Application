@echo off
rem Sunum kisayolu (dosya bilerek ASCII: cmd UTF-8 Turkce karakterleri bozuyor).
rem   demo.bat            -> her seyi baslat, arayuzu ac
rem   demo.bat normal     -> demo oturumu (normal ^| motion ^| lowspo2)
rem   demo.bat stop       -> her seyi durdur
chcp 65001 >nul
set PYTHONIOENCODING=utf-8
cd /d "%~dp0"
if /i "%~1"=="stop" goto :stop
if /i "%~1"=="normal" goto :scn
if /i "%~1"=="motion" goto :scn
if /i "%~1"=="lowspo2" goto :scn
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\demo.ps1
goto :end
:stop
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\demo.ps1 -Stop
goto :end
:scn
cd health_proto
..\.venv\Scripts\python.exe scripts\demo_pipeline.py --scenario %~1
:end
echo.
pause
