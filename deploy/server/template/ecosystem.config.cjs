/**
 * pm2 บนเซิร์ฟเวอร์ (task 048) — รันด้วย pm2-runtime จาก Task Scheduler ตอนเครื่องเปิด ใต้บัญชี crmsvc (ดู README.md)
 * ค่าลับอยู่ที่ C:\crm\config\*.env (ไม่อยู่ในชุดไฟล์) · ทุกโปรแกรมฟังเฉพาะ 127.0.0.1 — คนนอกเข้าผ่าน Tailscale Funnel
 *
 *   backend  127.0.0.1:3001   admin 127.0.0.1:3000   worker 127.0.0.1:3005   backup ทุกคืน 02:00
 */
const path = require('path');
const fs = require('fs');

const app = path.resolve(__dirname, '..');            // C:\crm\app\current
const crm = process.env.CRM_HOME || path.resolve(app, '..', '..'); // C:\crm
const cfg = path.join(crm, 'config');
const { parse } = require(path.join(app, 'backend', 'node_modules', 'dotenv'));
const envOf = (name) => {
  const f = path.join(cfg, name);
  if (!fs.existsSync(f)) throw new Error(`missing ${f}`);
  return parse(fs.readFileSync(f));
};
const backend = envOf('backend.env');
const node = process.execPath;
// ports: fixed on the server; CRM_*_PORT only to test a package next to a running system
const P = { backend: process.env.CRM_BACKEND_PORT || '3001', admin: process.env.CRM_ADMIN_PORT || '3000', worker: process.env.CRM_WORKER_PORT || '3005' };

module.exports = {
  apps: [
    {
      name: 'backend',
      cwd: path.join(app, 'backend'),
      script: node, args: ['dist/app.js'], interpreter: 'none',
      env: { ...backend, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: P.backend, BACKUP_DIR: path.join(crm, 'backups'), LAYER1_WORKER_URL: `http://127.0.0.1:${P.worker}` },
      max_memory_restart: '700M', time: true
    },
    {
      name: 'admin',
      cwd: path.join(app, 'admin'),
      script: node, args: ['server.js'], interpreter: 'none',
      env: { ...envOf('admin.env'), NODE_ENV: 'production', HOSTNAME: '127.0.0.1', PORT: P.admin, BACKEND_URL: `http://127.0.0.1:${P.backend}` },
      max_memory_restart: '700M', time: true
    },
    {
      name: 'worker',
      cwd: path.join(app, 'worker'),
      script: node, args: ['dist/worker/run-layer1.js', '--loop'], interpreter: 'none',
      env: { ...envOf('worker.env'), NODE_ENV: 'production', TRIGGER_HOST: '127.0.0.1', TRIGGER_PORT: P.worker, SMLLINECRM_API_URL: `http://127.0.0.1:${P.backend}` },
      max_memory_restart: '300M', time: true
    },
    {
      name: 'backup',
      cwd: path.join(app, 'ops'),
      script: node, args: ['backup.cjs', '--daily', '02:00'], interpreter: 'none',
      autorestart: true, max_memory_restart: '300M',
      env: { MONGODB_URI: backend.MONGODB_URI, CRM_BACKEND_DIR: path.join(app, 'backend'), BACKUP_DIR: path.join(crm, 'backups'), KEEP_DAYS: '30', TZ: 'Asia/Bangkok' },
      time: true
    }
  ]
};
