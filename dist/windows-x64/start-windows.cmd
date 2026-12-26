@echo off
setlocal
cd /d "%~dp0"
if not defined STACKLOG_DIR set "STACKLOG_DIR=%LOCALAPPDATA%\Stacklog"
if not defined STACKLOG_PORT set "STACKLOG_PORT=8731"
echo Keep this window open. Press Ctrl+C to stop Stacklog.
start "" /b powershell.exe -NoProfile -Command "$url='http://127.0.0.1:'+ $env:STACKLOG_PORT + '/'; for($i=0;$i -lt 30;$i++){try{if((Invoke-WebRequest -UseBasicParsing -TimeoutSec 1 $url).StatusCode -eq 200){Start-Process $url;break}}catch{}; Start-Sleep -Milliseconds 500}"
"%~dp0Stacklog.exe"
if errorlevel 1 pause
