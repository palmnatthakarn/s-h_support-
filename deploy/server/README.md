# ติดตั้ง SMLLineCRM บนเซิร์ฟเวอร์ (Windows Server 2019) — ไม่ต้องรีสตาร์ตเครื่อง

ระบบ 3 โปรแกรม (backend, หน้าเว็บ admin, worker) + สำรองข้อมูลทุกคืน รันด้วย **Node.js + pm2** ใต้บัญชี Windows แยก `crmsvc`
เปิดเองตอนเครื่องเปิด **โดยไม่ต้องมีใครล็อกอิน** · ทุกโปรแกรมฟังเฉพาะ `127.0.0.1` (ไม่เปิดพอร์ตออกนอกเครื่อง) · คนนอกเข้าผ่าน **Tailscale Funnel**

```
C:\crm\
  app\current\     ← ชุดไฟล์ที่ใช้อยู่ (ลิงก์ไปยัง app\crm-<วันเวลา>, เก็บชุดเก่าไว้ 3 ชุด)
  config\          ← ค่าลับ backend.env / admin.env / worker.env (คุณใส่เอง, ไม่อยู่ในชุดไฟล์)
  backups\         ← สำรองฐานข้อมูลทุกคืน 02:00 เก็บ 30 ชุด
  logs\  pm2\      ← log
```

## ครั้งแรก

### 0. บนคอมออฟฟิศ: สร้างชุดไฟล์
```powershell
powershell -ExecutionPolicy Bypass -File D:\s-h_support-\deploy\server\build-package.ps1
```
ได้ `D:\crm-packages\crm-<วันเวลา>.zip` → คัดลอกไปเซิร์ฟเวอร์ แล้วแตก zip (เช่นไว้ที่ `C:\Users\Administrator\Downloads\`)

### 1. ติดตั้ง Node.js (ไม่ต้องรีสตาร์ต)
ดาวน์โหลด `.msi` รุ่นเดียวกับคอมออฟฟิศ (ดู `node` ใน `package-info.json` ของชุดไฟล์) จาก https://nodejs.org แล้วติดตั้งแบบค่าเริ่มต้น
(ไม่ต้องติ๊ก "Tools for Native Modules")

### 2. สร้างบัญชี `crmsvc` (ไม่ใช่ admin)
PowerShell แบบ **Run as administrator**:
```powershell
New-LocalUser crmsvc -Password (Read-Host -AsSecureString "ตั้งรหัสผ่าน crmsvc") -PasswordNeverExpires -Description "SMLLineCRM service"
```
จดรหัสผ่านไว้ (ใช้ในขั้นที่ 3 ครั้งเดียว) · ไม่ต้องใส่กลุ่ม Administrators

### 3. ติดตั้งไฟล์
```powershell
powershell -ExecutionPolicy Bypass -File <โฟลเดอร์ที่แตก zip>\ops\install.ps1
```
สร้าง `C:\crm`, ตั้งสิทธิ์โฟลเดอร์, ลงทะเบียน Task Scheduler **SMLLineCRM** (ถามรหัสผ่าน `crmsvc` ในหน้าต่างของ Windows)
ครั้งแรกจะบอกว่า "ยังไม่มีไฟล์ค่าลับ" — ถูกต้อง ทำขั้นที่ 4 ต่อ

### 4. ใส่ค่าลับ (คุณทำเอง — อย่าส่งไฟล์เหล่านี้ทางแชท/อีเมล)
คัดลอกจากคอมออฟฟิศไปไว้ใน `C:\crm\config\` โดยเปลี่ยนชื่อ:

| คอมออฟฟิศ | เซิร์ฟเวอร์ |
|---|---|
| `D:\s-h_support-\line-kpi-system\.env` | `C:\crm\config\backend.env` |
| `D:\s-h_support-\line-kpi-admin\.env.production.local` | `C:\crm\config\admin.env` |
| `D:\s-h_support-\line-kpi-mcp\.env` | `C:\crm\config\worker.env` |

ค่า PORT / HOST / ที่อยู่ระหว่างโปรแกรม ตั้งให้ใน `ops\ecosystem.config.cjs` แล้ว ไม่ต้องแก้ในไฟล์
แล้วรันขั้นที่ 3 อีกครั้ง → "เปิดระบบแล้ว"

### 5. MongoDB Atlas: อนุญาต IP ของเซิร์ฟเวอร์
ดู IP: `(Invoke-RestMethod https://api.ipify.org)` → Atlas → Network Access → Add IP Address (ใส่ comment `server`)
**ห้าม**ใช้ `update-atlas-ip.ps1` ของคอมออฟฟิศบนเซิร์ฟเวอร์ (มันลบรายการ `office-auto` ของอีกเครื่อง)

### 6. ตรวจ
```powershell
powershell -ExecutionPolicy Bypass -File C:\crm\app\current\ops\status.ps1
```
ต้องเห็น `3001/health -> 200` และ `3000/login -> 200`

### 7. Tailscale Funnel (ที่อยู่เว็บสาธารณะ)
ติดตั้ง Tailscale (https://tailscale.com/download/windows) → ล็อกอินบัญชีเดียวกับคอมออฟฟิศ → PowerShell แบบ admin:
```powershell
tailscale funnel --bg --set-path /webhook http://127.0.0.1:3001/webhook
```
```powershell
tailscale funnel --bg http://127.0.0.1:3000
```
```powershell
tailscale funnel status
```
ได้ที่อยู่ใหม่ `https://<ชื่อเครื่อง>.<tailnet>.ts.net` (ต่างจากคอมออฟฟิศ)

## วันสลับจากคอมออฟฟิศ → เซิร์ฟเวอร์
ทดสอบที่อยู่ใหม่ให้ครบก่อน (เปิดหน้าเว็บ, ล็อกอิน) แล้วเปลี่ยน 5 จุดไปที่อยู่ใหม่:
1. bill-hub: `CRM_WEBHOOK_URL` (production = wrangler secret, staging = `wrangler.jsonc`) → `https://<ใหม่>/webhook/<channelId>`
2. Google Sheet: Apps Script ของชีต Service+IT → ที่อยู่ webhook ใหม่
3. Google Cloud Console → OAuth Client → Authorized redirect URIs: เพิ่ม `https://<ใหม่>/api/google/callback`
4. พนักงาน: เปิดที่อยู่ใหม่บนมือถือแล้ว "เพิ่มไปยังหน้าจอหลัก" ใหม่
5. หน้าเว็บ → บอร์ดงาน → ตั้งค่าทีม → "ลิงก์ในข้อความแจ้งเตือน" → `https://<ใหม่>` (ลิงก์ท้ายข้อความ LINE แจ้งงานเข้า)

จากนั้นหยุดระบบบนคอมออฟฟิศ (`npx pm2 stop all` ใน `deploy\office`) — **อย่ารันสองเครื่องพร้อมกันนาน** (งานตั้งเวลา/แจ้งเตือน LINE จะทำซ้ำ)
เก็บคอมออฟฟิศไว้เป็นเครื่องสำรอง 2 สัปดาห์

## อัปเดตครั้งต่อไป
สร้างชุดใหม่บนคอมออฟฟิศ (ขั้นที่ 0) → คัดลอก+แตก zip บนเซิร์ฟเวอร์ → รัน `ops\install.ps1` ของชุดใหม่
(หยุดระบบ → สลับชุด → เปิดระบบ ใช้เวลาไม่ถึงนาที · ถ้าชุดใหม่มีปัญหา: รัน `install.ps1` ของชุดเก่าใน `C:\crm\app\crm-...` เพื่อย้อนกลับ)

## คำสั่งที่ใช้บ่อย (PowerShell แบบ admin)
| ทำอะไร | คำสั่ง |
|---|---|
| ดูสถานะ | `powershell -ExecutionPolicy Bypass -File C:\crm\app\current\ops\status.ps1` |
| หยุดระบบ | `powershell -ExecutionPolicy Bypass -File C:\crm\app\current\ops\stop.ps1` |
| เปิดระบบ | `Start-ScheduledTask -TaskName SMLLineCRM` |
| กู้ข้อมูล | ดู `deploy\office\README.md` หัวข้อ "กู้ข้อมูล" — บนเซิร์ฟเวอร์รัน `restore.cjs` ใน `C:\crm\app\current\ops` โดยตั้ง `$env:CRM_BACKEND_DIR='C:\crm\app\current\backend'` และ `$env:MONGODB_URI` จาก `backend.env` |

## แก้ปัญหา
- Task **SMLLineCRM** ขึ้น "The user account does not have permission to run this task" / ไม่ยอมเริ่ม → ให้ `crmsvc` สิทธิ์ "Log on as a batch job" (secpol.msc → Local Policies → User Rights Assignment)
- เว็บไม่ขึ้น → `status.ps1` ดู log ท้ายสุด · `C:\crm\logs\start.log`
- **ห้ามรัน pm2 ของชุดไฟล์นี้บนคอมออฟฟิศ** ขณะที่ระบบออฟฟิศเปิดอยู่: pm2 บน Windows ใช้ช่องสื่อสาร (named pipe) ชื่อเดียวกันทั้งเครื่อง คำสั่งจะไปสั่งระบบออฟฟิศแทน

## ยังต้องทำเพิ่ม
- คัดลอก `C:\crm\backups` ออกนอกเครื่อง (Google Drive บริษัท) — เครื่องนี้เคยถูกแฮก ชุดสำรองต้องไม่อยู่แค่ในเครื่อง
