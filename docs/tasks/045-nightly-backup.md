# 045 — สำรองข้อมูลทุกคืน

- [x] `deploy/office/backup.cjs`: ดึงทุก collection ของ Atlas (Extended JSON canonical, gzip) + index + manifest ลง `D:\sah-crm-backups\<เวลา>` เขียนลง `.partial` ก่อนแล้วค่อยเปลี่ยนชื่อ · เก็บ 30 ชุด · สถานะ `last-backup.json`
- [x] `deploy/office/restore.cjs`: กู้ลงฐานที่ระบุ ไม่ยอมทับถ้าไม่ใส่ `--replace` · เทียบจำนวนกับ manifest
- [x] pm2 แอป `backup` cron 02:00 (`autorestart: false`) + `pm2 save`
- [x] ทดสอบ: สำรองจริง 24 collections / 349 docs / 64 KB · กู้ลงฐาน `sah_restore_test` ครบทุก collection จำนวนตรง ชนิด ObjectId/Date ถูก แล้วลบฐานทดสอบ · กันเขียนทับ · ลบชุดเก่าเกินจำนวน
- [ ] คัดลอกชุดสำรองออกนอกเครื่อง (Google Drive) — ยังไม่ทำ
- [ ] แจ้งเตือนเมื่อสำรองไม่สำเร็จ — ยังไม่ทำ (ดู `last-backup.json`)
