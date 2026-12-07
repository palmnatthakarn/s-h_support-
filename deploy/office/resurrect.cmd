@echo off
rem เปิด backend / admin / worker กลับมาตามรายการที่ pm2 save ไว้ — Task Scheduler เรียกตอน log on (ดู README.md)
cd /d "%~dp0"
"C:\Program Files\nodejs\node.exe" node_modules\pm2\bin\pm2 resurrect >> "%USERPROFILE%\.pm2\resurrect.log" 2>&1
