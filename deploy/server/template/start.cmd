@echo off
rem Task Scheduler "SMLLineCRM" (ตอนเครื่องเปิด, บัญชี crmsvc) เรียกไฟล์นี้ — pm2-runtime ทำงานค้างไว้จนกว่าจะสั่งหยุด task
set CRM_HOME=C:\crm
set PM2_HOME=C:\crm\pm2
cd /d "%~dp0"
"C:\Program Files\nodejs\node.exe" "%~dp0..\tools\node_modules\pm2\bin\pm2-runtime" ecosystem.config.cjs >> "C:\crm\logs\start.log" 2>&1
