## Feature: ชุดไฟล์ติดตั้งบนเซิร์ฟเวอร์ (Windows Server 2019, Node + pm2, ไม่ต้องรีสตาร์ต)
## วันที่: 2026-12-14
## เป้าหมาย: ย้ายระบบจากคอมออฟฟิศไปเซิร์ฟเวอร์โดยไม่ใช้ Docker (Hyper-V/Containers ยังไม่เปิด → ต้องรีสตาร์ต)

### ทำแล้ว
- [x] backend ฟัง `HOST` (ค่าเริ่มต้น 0.0.0.0 เหมือนเดิม) · worker trigger ฟัง `TRIGGER_HOST` → บนเซิร์ฟเวอร์ตั้ง 127.0.0.1 ทั้งหมด
- [x] `backup.cjs`/`restore.cjs` อ่าน `CRM_BACKEND_DIR` (ชุดไฟล์ไม่มีโฟลเดอร์ line-kpi-system)
- [x] `deploy/server/build-package.ps1` (รันบนคอมออฟฟิศ) → `D:\crm-packages\crm-<วันเวลา>[.zip]`: backend/worker = dist + node_modules production · admin = Next standalone + static · ops = สคริปต์ · tools = pm2 รุ่นเดียวกับออฟฟิศ · ไม่มีไฟล์ .env (ตรวจก่อนจบ)
- [x] `template/ecosystem.config.cjs`: อ่านค่าลับจาก `C:\crm\config\{backend,admin,worker}.env` · ตั้ง HOST/PORT/URL ภายในเอง · จำกัด RAM · backup 02:00 → `C:\crm\backups`
- [x] `install.ps1` (ติดตั้งและอัปเดต): โฟลเดอร์ + สิทธิ์ (`crmsvc` อ่านอย่างเดียว ยกเว้น backups/logs/pm2/admin\.next) · สลับชุดด้วย junction `app\current` เก็บ 3 ชุด · Task Scheduler ตอนเครื่องเปิด ใต้ `crmsvc` (pm2-runtime) ไม่ต้องล็อกอิน
- [x] `status.ps1`, `stop.ps1`, `start.cmd` · คู่มือ `deploy/server/README.md`
- [x] ทดสอบชุดไฟล์บนคอมออฟฟิศ (พอร์ต 3100/3101/3105, ฐานทดสอบว่าง, ไม่ผ่าน pm2): backend 200, admin 200, admin→backend 401 (proxy ทำงาน), worker 200, backup สำเร็จ · ทุกพอร์ตฟังเฉพาะ 127.0.0.1

### บทเรียน
- pm2 บน Windows ใช้ named pipe ชื่อเดียวกันทั้งเครื่อง (ไม่ขึ้นกับ PM2_HOME) — การทดสอบครั้งแรกด้วย pm2 ไปสั่งระบบออฟฟิศ ทำให้ backend ออฟฟิศหยุด ~1.5 นาที (10:15–10:16 วันที่ 14) · กู้คืนด้วย ecosystem ของออฟฟิศแล้ว

### ยังไม่ได้ทดสอบ (ต้องทำบนเซิร์ฟเวอร์)
- [ ] `install.ps1` (ต้องใช้ Administrator + บัญชี crmsvc) · Task Scheduler + pm2-runtime ใต้ crmsvc · เปิดเองหลังรีสตาร์ต
- [ ] Tailscale Funnel บนเซิร์ฟเวอร์ · Atlas IP ของเซิร์ฟเวอร์
- [ ] สำรองออกนอกเครื่อง
