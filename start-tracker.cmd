@echo off
cd /d "%~dp0"
echo Starting TRT Tracker at http://localhost:8787
echo Keep this window open while you use the app. Close it to stop.
start "" "http://localhost:8787"
node server.js
