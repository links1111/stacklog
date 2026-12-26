@echo off
setlocal
cd /d "%~dp0"
call npm ci
if errorlevel 1 goto fail
call npm run build
if errorlevel 1 goto fail
set "CGO_ENABLED=0"
set "GOARCH=amd64"
go build -trimpath -ldflags="-s -w" -o Stacklog.exe .
if errorlevel 1 goto fail
echo Build complete. Run start-windows.cmd.
exit /b 0
:fail
pause
exit /b 1
