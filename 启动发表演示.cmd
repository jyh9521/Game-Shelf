@echo off
setlocal
cd /d "%~dp0"
if exist ".data\runtime\node.exe" set "PATH=%CD%\.data\runtime;%PATH%"
call npm.cmd run demo
if errorlevel 1 pause
