@echo off
rem เปิด backend / admin / worker กลับมาตามรายการที่ pm2 save ไว้ — Task Scheduler เรียกตอน log on (ดู README.md)
cd /d "%~dp0"
rem update the Atlas access list first so the backend can reach MongoDB after an IP change
powershell -NoProfile -ExecutionPolicy Bypass -File update-atlas-ip.ps1 -Force >nul 2>&1
"C:\Program Files\nodejs\node.exe" node_modules\pm2\bin\pm2 resurrect >> "%USERPROFILE%\.pm2\resurrect.log" 2>&1
