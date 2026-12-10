## Feature: ย้ายระบบขึ้นเซิร์ฟเวอร์บริษัท (Windows Server 2019) + ล็อกอิน Gmail + ติดตั้งลงมือถือ
## วันที่: 2026-12-10
## เป้าหมาย: ระบบออนไลน์ 24 ชม. โดยไม่พึ่งคอมออฟฟิศ ไม่เสียเงิน และปลอดภัย (เครื่องเคยถูกแฮกมาก่อน)

2026-12-10: ผู้ใช้สั่งพักเรื่องย้ายเครื่อง — รันคอมออฟฟิศต่อ · ทำล็อกอิน Gmail ก่อน

### เครื่อง (ตรวจแล้ว 2026-12-10)
- Windows Server 2019 Datacenter · 12 threads · RAM ว่าง 4.2/7.7 GB · C: ว่าง 212 GB
- ยังไม่มี Node.js / Docker → **ไม่ใช้ Docker** ใช้ Node.js + pm2 แบบเดียวกับคอมออฟฟิศ (ทดสอบใช้งานจริงแล้ว)
- ระบบใช้ RAM ~0.3–0.6 GB, ดิสก์ ~1–2 GB

### ความปลอดภัย (ต้องผ่านก่อนเปิดใช้)
- [ ] ผู้ดูแลเครื่องยืนยัน: ช่องที่เคยโดนแฮกปิดแล้ว · RDP/SSH ไม่เปิดสู่อินเทอร์เน็ตตรง · Windows Update ล่าสุด
- [ ] บัญชี Windows แยก `crmsvc` (ไม่ใช่ admin) — โปรแกรมรันใต้บัญชีนี้, เข้าถึงได้แค่ `C:\crm`
- [ ] โปรแกรมฟังเฉพาะ 127.0.0.1 · ไม่เปิดพอร์ตขาเข้าในไฟร์วอลล์ · ทางเข้าจากนอกผ่าน Tunnel (Tailscale Funnel หรือ Cloudflare Tunnel) เท่านั้น
- [ ] `.env` อ่านได้เฉพาะ `crmsvc` + Administrators · ผู้ใช้ใส่ค่าลับเอง
- [ ] Atlas: เพิ่มเฉพาะ IP ของเซิร์ฟเวอร์ · บัญชี DB สิทธิ์เฉพาะฐาน `smllinecrm`
- [ ] สำรองฐานข้อมูลทุกคืนไปเก็บนอกเครื่อง (Google Drive บริษัท) เก็บ 30 วัน · ทดสอบกู้คืนจริง 1 ครั้ง
- [ ] pm2 จำกัด RAM: เกินค่าที่ตั้ง → รีสตาร์ตตัวเอง

### ติดตั้ง
- [ ] ผู้ใช้ติดตั้ง Node.js LTS (รุ่นเดียวกับคอมออฟฟิศ) ด้วยบัญชี Administrator
- [ ] สร้างโปรแกรมบนคอมออฟฟิศ → คัดลอกเฉพาะไฟล์ที่รันได้ไป `C:\crm` (เซิร์ฟเวอร์ไม่ต้องมีเครื่องมือ build)
- [ ] pm2 + Task Scheduler เปิดเองหลังรีสตาร์ตเครื่อง (แบบคอมออฟฟิศ)
- [ ] Tunnel → ได้ลิงก์ https ถาวร · ถ้าใช้ Cloudflare: ลิงก์ `*.workers.dev` เป็นทางเข้า

### ฟีเจอร์
- [x] ล็อกอินด้วย Gmail (Google OAuth) — เข้าได้เฉพาะอีเมลที่อยู่ในหน้า "ผู้ใช้งาน" · รหัสผ่านยังใช้ได้ทุกคน
  - backend: `GET /auth/google/config`, `POST /auth/google {code, redirectUri}` แลก code กับ Google เอง (client secret อยู่แค่ backend) · ตรวจ iss/aud/exp/email_verified · AdminUser.email (unique, partial index)
  - admin: `/api/google/start` (state cookie) → Google → `/api/google/callback` → cookie เดิม · origin จาก x-forwarded-host หรือ `PUBLIC_BASE_URL`
  - ปุ่มโผล่เมื่อ backend มี `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` (ผู้ใช้ใส่เองใน `line-kpi-system/.env`)
  - [x] ผู้ใช้สร้าง OAuth Client (โหมด Testing + Test users เพราะ Publish ต้องมีโดเมนของตัวเอง) + ใส่ค่า + ล็อกอินจริงผ่าน 2026-12-10
- [x] ติดตั้งลงมือถือได้ (PWA): `app/manifest.ts` (เปิดที่ /tasks, เต็มจอ) + ไอคอน PNG ใน `public/pwa-icon/` วาดด้วย `scripts/make-pwa-icons.cjs` (next/og ใช้บน Windows ไม่ได้) · middleware ปล่อย manifest/ไอคอนโดยไม่ต้องล็อกอิน
  - แก้บั๊กเดิม: ยังไม่ล็อกอิน + เปิดผ่าน Funnel → ถูกส่งไป https://localhost:3000/login · ตอนนี้ redirect ใช้ origin จริง
- [ ] ลิงก์เว็บใหม่ในข้อความแจ้งเตือน LINE
- [ ] bill-hub เก็บข้อความ LINE ที่ส่งต่อไม่สำเร็จ แล้วส่งซ้ำ (กันหายตอนเครื่องรีสตาร์ต/อัปเดต)

### ย้ายจริง (คอมออฟฟิศยังทำงานจนกว่าจะทดสอบครบ)
- [ ] ทดสอบบนเซิร์ฟเวอร์: หน้าเว็บ, ล็อกอิน Gmail, AI คัดแยก (กลุ่ม DEMO), ชีต Service+IT, แจ้ง LINE
- [ ] เปลี่ยนลิงก์ webhook ของ bill-hub + สคริปต์ในชีต → เซิร์ฟเวอร์
- [ ] ปิด pm2 บนคอมออฟฟิศ · เก็บไว้เป็นเครื่องสำรอง 2 สัปดาห์

### ข้อควรระวัง
- ไม่แตะโปรแกรม/ไฟล์อื่นบนเซิร์ฟเวอร์ · ไม่ใช้ดิสก์ D:
- ผู้ใช้เป็นคนรันคำสั่งที่ต้องใช้สิทธิ์ Administrator และใส่ค่าลับเองทั้งหมด
- งาน 039–041 ต้อง push ขึ้น GitHub ก่อน (ผู้ใช้สั่งเอง)

### ไฟล์ที่ห้ามแตะ
- `line-kpi-system/.env`, `line-kpi-admin/.env.local`, `.env.production.local`, `dist/`, `.next/`
