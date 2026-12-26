#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ ! -x node_modules/.bin/esbuild ] || [ ! -f node_modules/lucide/dist/umd/lucide.min.js ]; then
  npm ci
fi
npm run build
mkdir -p dist/windows-x64
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o dist/windows-x64/Stacklog.exe .
awk '{sub(/\r$/, ""); printf "%s\r\n", $0}' start-windows.cmd > dist/windows-x64/start-windows.cmd
cd dist/windows-x64
zip -j ../Stacklog-windows-x64.zip Stacklog.exe start-windows.cmd
