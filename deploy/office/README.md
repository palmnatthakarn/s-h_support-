# รันบนเครื่อง Windows ที่ออฟฟิศ (ฟรี)

ไม่ใช้ Docker: รัน 3 โปรแกรมด้วย Node + pm2 · ฐานข้อมูล MongoDB Atlas M0 · URL https ฟรีด้วย Tailscale Funnel
บอท LINE ยังชี้ webhook ไปที่ bill-hub (Cloudflare Worker) ซึ่งส่ง webhook ดิบต่อมาที่นี่ (`CRM_WEBHOOK_URL`) — คำสั่ง `#ส่งบิล` จึงทำงานเหมือนเดิม

```
LINE → bill-hub (Cloudflare) ──ส่งต่อ body+ลายเซ็นเดิม──▶ https://<เครื่อง>.<tailnet>.ts.net/webhook/<channelId>
                                                          └ Tailscale Funnel → 127.0.0.1:3001 backend
                                       https://<เครื่อง>.<tailnet>.ts.net/  → 127.0.0.1:3000 admin
```

| โปรแกรม | ที่อยู่ในเครื่อง | เปิดออกอินเทอร์เน็ต |
|---|---|---|
| backend (`line-kpi-system`) | 127.0.0.1:3001 | เฉพาะ `/webhook/*` |
| admin (`line-kpi-admin`) | 127.0.0.1:3000 | `/` (มีหน้าล็อกอิน) |
| worker (`line-kpi-mcp`) | 127.0.0.1:3005 | ไม่เปิด |

`/api/v1/*` ของ backend ไม่เปิดออกนอกเครื่อง — หน้าแอดมินเรียกผ่าน proxy ฝั่ง server

## ติดตั้งครั้งแรก

1. **MongoDB Atlas M0** — Project ใหม่, Region Singapore, user สิทธิ์ `readWrite` เฉพาะฐาน `smllinecrm`
   Network Access: IP สาธารณะของออฟฟิศ (ดูได้ที่ https://ifconfig.me) — ไม่เปิด `0.0.0.0/0`
2. `powershell -ExecutionPolicy Bypass -File deploy\office\setup-env.ps1` → สร้าง `.env` 3 ไฟล์ (สุ่ม API_KEY/JWT_SECRET)
3. ใส่ `MONGODB_URI` ใน `line-kpi-system\.env`
4. Build (ต้องมี `.env.production.local` ของ admin ก่อน build):
   ```
   cd line-kpi-system && npm ci && npm run build
   cd ..\line-kpi-mcp && npm ci && npm run build
   cd ..\line-kpi-admin && npm ci && npm run build
   ```
5. รัน: `cd deploy\office && npm ci && npm start` · ดูสถานะ `npm run status` · log `npm run logs`
6. เปิด http://localhost:3000 → ล็อกอิน `superadmin` / `superadmin` → **เปลี่ยนรหัสทันที**
7. หน้าแอดมิน: เพิ่ม LINE OA (Channel ID / secret / access token ของบอทเดียวกับ bill-hub) แล้วตั้ง AI provider, ที่เก็บรูป (R2) ใน Settings
8. Tailscale: ล็อกอิน แล้วเปิด Funnel (ครั้งแรกต้องกดอนุญาต Funnel ในหน้า admin ของ Tailscale)
   ```
   tailscale funnel --bg --set-path /webhook http://127.0.0.1:3001/webhook
   tailscale funnel --bg http://127.0.0.1:3000
   tailscale funnel status
   ```
9. bill-hub: ตั้ง var `CRM_WEBHOOK_URL = https://<เครื่อง>.<tailnet>.ts.net/webhook/<channelId>` แล้ว deploy

## เปิดเองหลังรีสตาร์ตเครื่อง

`npm start` สั่ง `pm2 save` ให้แล้ว · Task Scheduler ชื่อ **SMLLineCRM pm2 resurrect** (เมื่อ log on, หน่วง 30 วิ) เรียก `deploy\office\resurrect.cmd`
สร้างใหม่ (PowerShell):
```
$a = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument '/c "D:\s-h_support-\deploy\office\resurrect.cmd"'
$t = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME; $t.Delay = 'PT30S'
Register-ScheduledTask -TaskName 'SMLLineCRM pm2 resurrect' -Action $a -Trigger $t
```
log ของการเปิดเอง: `%USERPROFILE%\.pm2\resurrect.log`
ต้องมีคนล็อกอินเข้า Windows ก่อน ระบบถึงจะเปิด
Tailscale เป็น Windows service เปิดเองอยู่แล้ว และ Funnel (`--bg`) จำค่าไว้

## IP ออฟฟิศเปลี่ยน → อัปเดต Atlas เอง

IP สาธารณะของออฟฟิศเปลี่ยนได้ (มักหลังรีสตาร์ตเราเตอร์) ถ้า IP ไม่อยู่ใน Atlas access list backend จะต่อฐานไม่ได้
(`Fatal startup error ... IP that isn't whitelisted` แล้ว pm2 รีสตาร์ตวน) — `update-atlas-ip.ps1` แก้ให้เอง:

- ตรวจ IP (https://api.ipify.org) ถ้าเปลี่ยน → เพิ่ม IP ใหม่ใน Atlas (comment `office-auto`) แล้วลบ `office-auto` อันเก่า · รายการที่เพิ่มเองไม่แตะ
- รันตอน log on (ใน `resurrect.cmd` ก่อน pm2) และทุก 15 นาที (Task Scheduler **SMLLineCRM Atlas IP update**)
- log: `%USERPROFILE%\.pm2\atlas-ip.log` · IP ล่าสุด: `%USERPROFILE%\.pm2\atlas-ip.txt` · บังคับรัน: `powershell -ExecutionPolicy Bypass -File update-atlas-ip.ps1 -Force`

ตั้งครั้งแรก: Atlas → Project → Access Manager → Applications → **Service Account** สิทธิ์ **Project Network Access Manager** อย่างเดียว
(ไม่ต้องใส่ API access list — ถ้าใส่ IP ออฟฟิศ พอ IP เปลี่ยนสคริปต์ก็เรียก API ไม่ได้) แล้วใส่ค่าเองใน `deploy\office\.env` (ไม่ขึ้น git):
```
ATLAS_PROJECT_ID=
ATLAS_CLIENT_ID=
ATLAS_CLIENT_SECRET=
```
**secret ของ service account มีวันหมดอายุ** — หมดแล้วสคริปต์ขึ้น ERROR ใน log ต้องออก secret ใหม่มาใส่

สร้าง task ใหม่ (PowerShell):
```
$a = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "D:\s-h_support-\deploy\office\update-atlas-ip.ps1"'
$t = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 15)
Register-ScheduledTask -TaskName 'SMLLineCRM Atlas IP update' -Action $a -Trigger $t
```

## ข้อจำกัด

- เครื่องปิด/หลับ/ฝาพับ = ระบบหยุด และ**ข้อความช่วงนั้นหาย** (bill-hub ส่งต่อครั้งเดียว ไม่ส่งซ้ำ)
  → ตั้ง Power Options: ไม่ sleep เมื่อเสียบไฟ, ปิดฝาแล้วไม่ทำอะไร
- IP เปลี่ยนระหว่างวัน: ระบบหยุดต่อฐานได้สูงสุด ~15 นาที จนสคริปต์รอบถัดไปอัปเดต
- Atlas M0 ไม่มี backup อัตโนมัติ, จุได้ 512 MB
- worker เปิดพอร์ต 3005 บน `0.0.0.0` (โค้ดไม่ให้ตั้ง host) — มี API key ป้องกัน และ Windows Firewall ควรบล็อกขาเข้า
- Layer 2 AI agent (`smllinecrm-agent`) อยู่นอก repo นี้ — ไม่มีก็ได้ คิว Layer 2 แค่ค้างไว้

## สำรองข้อมูลทุกคืน (task 045)

pm2 รัน `backup.cjs --daily 02:00` (แอปชื่อ `backup`) ค้างไว้ สถานะ `online` — สำรองทุกคืน **02:00** และตอนเริ่มถ้าชุดล่าสุดเก่ากว่า 20 ชม. (เช่นเครื่องปิดตอนตี 2)

- ที่เก็บ: `D:\sah-crm-backups\<YYYY-MM-DD_HHmmss>\` (ทุก collection เป็น `.jsonl.gz` + index + `manifest.json`) — เก็บ 30 ชุดล่าสุด
- ผลครั้งล่าสุด: `D:\sah-crm-backups\last-backup.json` (`"ok": true/false`) หรือ `npx pm2 logs backup --lines 20 --nostream`
- สำรองเดี๋ยวนี้: `npx pm2 restart backup` หรือ `node backup.cjs`
- เปลี่ยนที่เก็บ/จำนวน: ตั้ง `BACKUP_DIR` / `KEEP_DAYS` ใน `env` ของแอป `backup` ใน `ecosystem.config.cjs` แล้ว `npx pm2 start ecosystem.config.cjs --only backup && npx pm2 save`

### กู้ข้อมูล

```powershell
# 1) ลองกู้ลงฐานทดสอบก่อน (ไม่แตะฐานจริง) — เทียบจำนวนกับ manifest ให้เอง
node restore.cjs D:\sah-crm-backups\<โฟลเดอร์> --to sah_restore_test

# 2) เกิดเหตุจริง: หยุดระบบ → กู้ทับฐานจริง → เปิดระบบ
npx pm2 stop backend worker
node restore.cjs D:\sah-crm-backups\<โฟลเดอร์> --to smllinecrm --replace
npx pm2 start backend worker
```

ข้อจำกัด: ชุดสำรองอยู่บนดิสก์เครื่องนี้เครื่องเดียว — ถ้าดิสก์เสียหรือเครื่องหาย ชุดสำรองหายด้วย ควรคัดลอกออกไปที่อื่น (Google Drive / USB) เป็นระยะ
