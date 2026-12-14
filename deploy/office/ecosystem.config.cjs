/**
 * รันระบบบนเครื่อง Windows ที่ออฟฟิศ ด้วย Node + pm2 (ไม่ใช้ Docker) — ดู deploy/office/README.md
 * แต่ละโปรแกรมอ่านค่าจาก .env ในโฟลเดอร์ของตัวเอง (สร้างด้วย setup-env.ps1 — ไม่ขึ้น git)
 *
 *   backend  127.0.0.1:3001  รับ webhook LINE (/webhook/<channelId>) + API
 *   admin    127.0.0.1:3000  หน้าแอดมิน (คุย backend ผ่าน proxy ฝั่ง server)
 *   worker   127.0.0.1:3005  Layer 1 ตรวจห้องที่ลูกค้ารอนาน ทุก 30 นาที
 *   backup   สำรองฐานข้อมูลลง D:\sah-crm-backups ทุกคืน 02:00 (backup.cjs) — ทำงานค้างไว้ ตั้งเวลาเอง
 */
const path = require('path');
const root = path.resolve(__dirname, '..', '..');

module.exports = {
  apps: [
    {
      name: 'backend',
      cwd: path.join(root, 'line-kpi-system'),
      script: 'dist/app.js',
      env: { NODE_ENV: 'production' },
      max_memory_restart: '700M',
      time: true
    },
    {
      name: 'admin',
      cwd: path.join(root, 'line-kpi-admin'),
      script: 'node_modules/next/dist/bin/next',
      args: 'start -H 127.0.0.1 -p 3000',
      env: { NODE_ENV: 'production' },
      max_memory_restart: '700M',
      time: true
    },
    {
      name: 'worker',
      cwd: path.join(root, 'line-kpi-mcp'),
      // run-layer1.js เริ่มทำงานเฉพาะเมื่อ process.argv[1] คือไฟล์ตัวเอง — ถ้าให้ pm2 โหลดเป็นสคริปต์ JS
      // argv[1] จะเป็นตัวห่อของ pm2 แล้ว worker จะเงียบ (online แต่ไม่ทำอะไร) จึงสั่ง node ตรง ๆ แทน
      script: process.execPath,
      args: ['dist/worker/run-layer1.js', '--loop'],
      interpreter: 'none',
      env: { NODE_ENV: 'production' },
      max_memory_restart: '300M',
      time: true
    },
    {
      name: 'backup',
      cwd: __dirname,
      script: process.execPath,
      args: ['backup.cjs', '--daily', '02:00'],
      interpreter: 'none',
      // stays running and backs up every night at 02:00 itself (pm2's cron_restart never re-ran the finished app),
      // plus once at start when the last good backup is older than 20 hours
      autorestart: true,
      max_memory_restart: '300M',
      env: { TZ: 'Asia/Bangkok' },
      time: true
    }
  ]
};
