## Feature: บอร์ดงาน (Support Board ใน CRM)
## วันที่: 2026-12-07
## เป้าหมาย: ให้ทีม IT / บัญชี / CS เปิดการ์ดงานจากข้อความลูกค้าใน LINE แล้วติดตามจนปิดงาน โดยมีเวลา SLA ของแต่ละฝ่าย

ยกมาจาก Support Board (`D:\support s@h`, Cloudflare) — กฎงานเดิม T01–T10 ใช้ต่อทั้งหมด

### ที่ตกลงแล้ว (ผู้ใช้ "โอเค เริ่มเลย")
- เมนูใหม่ "บอร์ดงาน" (`/tasks`) — 3 คอลัมน์ To Do / Doing / Done, 8 สถานะ
- คนทำงานล็อกอินด้วยบัญชีผู้ใช้ของ CRM (AdminUser) + ฝ่ายและบทบาทงาน (admin / head / employee / viewer) ผูกกับพนักงาน (LINE userId) ได้
- สร้างการ์ดด้วยมือ (จากข้อความในกลุ่ม หรือเปล่า ๆ) — ให้ AI สร้างการ์ดเป็นงานภายหลัง
- ประเภทปัญหาใช้รายการเดียวกับ CRM: เพิ่มช่อง `department` + `code` แล้วเพิ่ม IT-01…CS-06 (ชื่อซ้ำของเดิมให้ผูกโค้ดกับของเดิม)
- SLA (นาที รับงาน/ตอบครั้งแรก/แก้เสร็จ): IT 10/15/240 · ACC 10/30/480 · CS 5/15/120 — แก้ได้ในหน้าตั้งค่าทีม
- Support Board บน Cloudflare รันต่อจนบอร์ดนี้ทดสอบผ่าน แล้วค่อยปลด (ไม่ย้ายข้อมูล)

### ⚙️ Backend (`line-kpi-system`)
- [x] Model: `Department` (code, name, SLA) seed IT/ACC/CS · `Task` · `TaskEvent` (ประวัติ เพิ่มอย่างเดียว) · `Counter` (เลขงาน)
- [x] AdminUser: `taskRole`, `departments`, `employeeId`
- [x] IssueCategoryMaster: `department`, `code` + seed IT-01…CS-06
- [x] `services/TaskService.ts`: สิทธิ์ (อ่าน/ทำ/หัวหน้า), สร้าง, รับงาน (atomic), มอบ, เปลี่ยนสถานะ, ปิด, เปิดใหม่, ส่งต่อฝ่าย, ยกเลิก, แก้ไข, โน้ต · version กันแก้ทับ (409)
- [x] `/api/v1/tasks` (API key + JWT + สิทธิ์ `tasks`) · `/tasks/staff`, `/tasks/departments` แก้ได้เฉพาะ superadmin / สิทธิ์ `users`

### 🎨 Frontend (`line-kpi-admin`)
- [x] `/tasks` บอร์ด: ลากการ์ด, กรองฝ่าย/งานของฉัน/ค้นหา, SLA สี
- [x] หน้าต่างรายละเอียดงาน: ข้อความที่แนบ (รูปด้วย), ปุ่มตามสถานะ, ประวัติ, โน้ต
- [x] สร้างงาน: เลือกกลุ่ม → ติ๊กข้อความ → ฝ่าย/หมวด/ความเร่งด่วน/ผู้รับผิดชอบ
- [x] `/tasks/team` ตั้งค่าทีม: ฝ่าย+บทบาทของผู้ใช้, SLA
- [x] สิทธิ์ใหม่ `tasks` ครบ 5 จุด (PermissionGroup.ts + types/api.ts, middleware.ts, Sidebar.tsx, PERMISSION_LABELS)

### 🧪 Test
- [x] `npx tsc --noEmit` ทั้ง backend/admin + `npm run lint` admin
- [x] รันจริงบนเครื่องออฟฟิศ (pm2, Atlas M0 ของเครื่องนี้) 2026-12-07: สร้างงาน #1 จากข้อความกลุ่ม DEMO → รับ → เริ่มทำ → รอลูกค้า → ลากไป Done → ปิด → เปิดใหม่ → ส่งต่อ IT (เวลา SLA คงเดิม) · แก้ด้วย version เก่า = 409 · กดรับพร้อมกัน 3 ครั้ง = 200 หนึ่งครั้ง 409 สองครั้ง · งาน #2 ยกเลิกแล้ว
- [ ] ยังไม่ได้ทดสอบด้วยผู้ใช้ที่ไม่ใช่ superadmin (หัวหน้า/พนักงาน/ดูอย่างเดียว) — ต้องสร้างผู้ใช้จริงก่อน

### 🚀 Deploy
- [x] build แล้ว `npm run restart` ใน `deploy/office`

### ข้อควรระวัง
- ไม่แตะการรับข้อความ การวัดเวลาตอบ และ AI สรุปรายวัน
- เพิ่มฟิลด์ใน IssueCategoryMaster แบบไม่บังคับ — AI/MCP ที่อ่านรายการเดิมต้องทำงานเหมือนเดิม
- ไม่ปิดงานอัตโนมัติ (กฎ 5) · ส่งต่อฝ่ายไม่รีเซ็ตเวลา SLA (T04)

### ไฟล์ที่ห้ามแตะ
- `line-kpi-system/.env`, `line-kpi-admin/.env.local`, `.env.production.local`, `dist/`, `.next/`
