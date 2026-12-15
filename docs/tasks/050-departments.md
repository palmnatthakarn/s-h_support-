# 050 — เพิ่ม/แก้ฝ่ายได้เอง (เลิกฝังตายตัว IT / ACC / CS)

สถานะ: **ทำแล้ว 2026-12-15** — ใช้งานจริงบนเครื่องออฟฟิศ · ทดสอบ API 24/24 ผ่าน (ล้างข้อมูลทดสอบแล้ว) · ทดสอบหน้าจอบนชุดแยกแล้ว (ผู้ดูแล หัวหน้า พนักงาน มือถือ โหมดมืด)

ทำเพิ่มจากแผน: หน้า **ประเภทปัญหา** ใส่ฝ่ายและรหัสหมวดได้ (เดิมไม่มีช่องนี้ ฝ่ายใหม่จึงเพิ่มหมวดไม่ได้) · รหัสหมวดซ้ำ → 409 · แปลงเป็นตัวใหญ่ให้
ต่างจากแผน: ไม่ได้ทำ cache แยก service แต่ใช้ทะเบียนในหน่วยความจำใน `types/tasks.ts` (`isDepartment` / `isActiveDepartment` ยังเป็นฟังก์ชัน sync) รีเฟรชตอนเปิดระบบ หลังแก้ฝ่าย และทุก 60 วิ (`services/Departments.ts`)

## ตอนนี้เป็นอย่างไร
- ฝ่ายถูกฝังในโค้ด `DEPARTMENTS = ['IT','ACC','CS']` ทั้งสองฝั่ง
  - `line-kpi-system/src/types/tasks.ts:6` และ `line-kpi-admin/src/lib/tasks.ts:6`
- ตาราง `departments` ใน Mongo มีอยู่แล้ว (ชื่อ, SLA 3 ค่า, กลุ่ม LINE แจ้งเตือน) แต่ `code` ถูกล็อกด้วย `enum: DEPARTMENTS`
  - seed จาก `DEFAULT_DEPARTMENTS` ตอนเปิดระบบ
- แก้ชื่อและ SLA ได้ที่ **บอร์ดงาน → ตั้งค่าทีม** (`DeptRow` ใน `tasks/team/page.tsx`) แต่เพิ่มฝ่ายไม่ได้
- AI คัดแยก (`TriageService.ts:97`) อ่านรายชื่อฝ่ายจาก DB อยู่แล้ว แต่ผลลัพธ์ผ่าน `isDepartment()` ที่ใช้ค่าตายตัว

## เป้าหมาย
- ผู้มีสิทธิ์ `team-settings` เพิ่มฝ่ายใหม่ แก้ไข และปิดใช้งานฝ่ายได้จากหน้าเว็บ ไม่ต้องแก้โค้ด
- ฝ่ายใหม่ใช้ได้ทุกที่ทันที: บอร์ด, สร้างงาน, ส่งต่อฝ่าย, AI คัดแยก, ชีต, ประเภทปัญหา, KPI, ตั้งค่าทีม

## การตัดสินใจ (เสนอไว้ ยืนยันกับผู้ใช้ก่อนเริ่มถ้ามีข้อสงสัย)
1. **เมนู:** เพิ่มเมนูย่อยใต้ "บอร์ดงาน" ชื่อ **"ฝ่ายและ SLA"** `/tasks/departments` สิทธิ์ `team-settings`
   - ย้าย `DeptRow` ออกจากหน้าตั้งค่าทีมมาไว้ที่นี่
   - ตั้งค่าทีมเหลือแค่เรื่องคน
2. **รหัสฝ่าย (code):** ตัวพิมพ์ใหญ่ A–Z/0–9 ยาว 2–10 ตัว เช่น `HR`, `SALES`
   - **แก้ไม่ได้หลังสร้าง** เพราะงานเก่า ผู้ใช้ และหมวดอ้างถึงรหัสนี้
   - ชื่อแสดงผลแก้ได้ตลอด
3. **ลบไม่ได้ ปิดใช้งานได้** (`isActive: false`)
   - ปิดได้เมื่อไม่มีงานค้าง (OPEN_STATUSES) ในฝ่ายนั้น
   - ฝ่ายที่ปิดไม่โผล่ในตัวเลือก สร้างงาน / ส่งต่อ / AI / ชีต / หมวดใหม่
   - ยังโผล่ในตัวกรอง ประวัติ งานที่จบแล้ว และ KPI ย้อนหลัง
4. **สี:** เลือกจากชุดสีสำเร็จรูป 8 สี (`color` เป็นชื่อสี เช่น sky/violet/emerald/amber/rose/teal/indigo/orange)
   - ไม่ให้ใส่ hex เอง
   - IT/ACC/CS ได้สีเดิม
5. **คำอธิบายฝ่ายสำหรับ AI** (`aiHint` เช่น "ลาป่วย เงินเดือน สวัสดิการ") ใส่ลงใน prompt คัดแยก
   - ฝ่ายใหม่ไม่มีคำอธิบาย AI จะเดาจากชื่ออย่างเดียว ซึ่งแม่นน้อย
6. **ลำดับ** (`order`) ใช้เรียงในตัวเลือกและคอลัมน์ KPI

## งาน

### Backend (`line-kpi-system`)
- [ ] `models/Department.ts`
  - เอา `enum` ออก
  - เพิ่ม `isActive` (default true), `color`, `aiHint` (≤300), `order`
  - seed เดิมใช้ `$setOnInsert` ต่อได้ (ไม่ทับค่าที่แก้แล้ว)
  - เพิ่มสีเริ่มให้ IT/ACC/CS
- [ ] `services/Departments.ts` (ใหม่)
  - `listDepartments({ activeOnly })` มี cache ในหน่วยความจำ 60 วิ และล้างทันทีเมื่อมีการแก้
  - `departmentExists(code, { activeOnly })`
- [ ] แทน `isDepartment()` (sync, ค่าตายตัว) ด้วยการเช็กกับ DB ทุกจุด
  - `TaskService.ts`: list, create:203, transfer:327 (ใช้ activeOnly)
  - `TriageService.ts:155` (activeOnly)
  - `SheetIntakeService.ts:73`
  - `routes/taskRoutes.ts:95,111`
  - `routes/triageRoutes.ts:63,206`
  - `routes/sheetRoutes.ts:49`
  - `routes/issueCategoryRoutes.ts:12` (ข้อความ error ยัง hardcode "IT, ACC or CS")
  - `routes/adminUserRoutes.ts:141`
- [ ] เอา `enum: DEPARTMENTS` ออกจาก schema ทั้งหมด
  - `Task.ts:42`, `AdminUser.ts:40`, `IssueCategoryMaster.ts:22`, `SheetSource.ts:64,111`, `TriageSuggestion.ts:67,85`
  - ให้ service เป็นตัวตรวจแทน
- [ ] `types/tasks.ts`
  - `type Department = string`
  - `DEPARTMENTS` เหลือไว้แค่เป็นค่า seed (ย้ายชื่อเป็น `SEED_DEPARTMENT_CODES`)
- [ ] API (สิทธิ์ `team-settings`)
  - `POST /api/v1/tasks/departments` `{code,name,acceptMin,responseMin,resolveMin,color,aiHint}`
    - code ซ้ำ → 409
    - รูปแบบผิด → 400
  - `PUT /departments/:code` รับฟิลด์ใหม่เพิ่ม และ `isActive`
    - ปิดตอนมีงานค้าง → 400 "ยังมีงานค้าง N งาน"
  - `GET /tasks/meta` ส่ง `departments` พร้อม `isActive`, `color`, `order`
- [ ] AI prompt (`TriageService.ts:97`)
  - ส่งเฉพาะฝ่ายที่เปิดอยู่ พร้อม `aiHint`
  - บรรทัดตัวอย่าง IT/ACC ที่ :109 เก็บไว้ได้ (เป็นแค่ตัวอย่าง)
- [ ] KPI (`TaskKpi.ts`) อ่านจาก DB อยู่แล้ว ตรวจว่า `byDepartment` รองรับรหัสใหม่

### Admin (`line-kpi-admin`)
- [ ] `lib/tasks.ts`: `Department = string` · `DepartmentInfo` เพิ่ม `isActive`, `color`, `aiHint`, `order` · ลบ `DEPARTMENTS` คงที่
- [ ] หน้าใหม่ `app/(dashboard)/tasks/departments/page.tsx`
  - ตารางฝ่าย (ย้าย `DeptRow` มา): ชื่อ, SLA 3 ช่อง, สี, คำอธิบายให้ AI, ลำดับ, สวิตช์เปิด/ปิด
  - ปุ่ม **"+ เพิ่มฝ่าย"** เปิด dialog ใส่ รหัส / ชื่อ / SLA (ค่าเริ่มเหมือน CS) / สี / คำอธิบาย
  - หมายเหตุใต้ฟอร์ม: "เพิ่มฝ่ายแล้ว อย่าลืม: ใส่คนเข้าฝ่ายที่ตั้งค่าทีม, เพิ่มประเภทปัญหาของฝ่าย, ผูกกลุ่ม LINE แจ้งเตือน"
- [ ] `components/Sidebar.tsx:23` เพิ่ม `{ label: 'ฝ่ายและ SLA', href: '/tasks/departments', icon: Building2, permission: 'team-settings' }`
- [ ] แทนรายการฝ่ายตายตัวด้วย `meta.departments`
  - `tasks/team/page.tsx:110` (checkbox ฝ่ายของผู้ใช้)
  - `components/tasks/SheetPanel.tsx:155,209,288`
  - `components/TaskKpiPanel.tsx:49-51` (คอลัมน์ CSV ฝ่าย)
  - `employees/SyncFromChatDialog.tsx:11`
  - หน้าประเภทปัญหา (ตัวเลือกฝ่าย)
  - NewTaskDialog / TaskDrawer ส่งต่อฝ่าย / TriageDialog ใช้เฉพาะฝ่ายที่เปิด
- [ ] `components/tasks/ui.tsx:11` `DeptPill` รับสีจากข้อมูลฝ่าย (map ชื่อสี → class เขียนครบทุกสีในไฟล์ให้ Tailwind เห็น) · ไม่รู้จักสี → สีเทา

### ตรวจ / ทดสอบ (ใช้ DB จริง ระวังอย่าทิ้งข้อมูลทดสอบ)
- [ ] `tsc --noEmit` ทั้งสองแอป → build → `pm2 restart backend admin` (จาก `deploy/office` **ห้ามเปิด pm2 ตัวที่สอง**)
- [ ] เพิ่มฝ่ายทดสอบ `TEST` → สร้างงาน, ส่งต่อไป/กลับ, เห็นในบอร์ด/ตัวกรอง/KPI → ปิดใช้งาน
  - ปิดตอนมีงานค้าง → ต้องถูกปฏิเสธ
  - หลังทดสอบ: ยกเลิก/ลบงานทดสอบ และลบฝ่าย `TEST` ด้วยสคริปต์ (ไม่มีปุ่มลบในหน้าเว็บ)
- [ ] code ซ้ำ → 409 · รหัสผิดรูป → 400 · ไม่มีสิทธิ์ → 403
- [ ] งานเดิม IT/ACC/CS แสดงเหมือนเดิม และ KPI 1–14 ธ.ค. ต้องได้ตัวเลขเดิม
  - Super Admin รับ 5 (1) ปิด 3 (2) เฉลี่ย 410
  - พนักงาน A 2 (0) 2 (1) 1949
  - พนักงาน B 1 (1) 1 (1) 4
- [ ] ให้ผู้ใช้ล็อกอินแล้วดูหน้า "ฝ่ายและ SLA" และ "งานที่จบแล้ว" (ทำไว้แล้ว commit 383e4fe ยังไม่มีใครเห็นหน้าจอจริง) ด้วยตัวเอง

## ระวัง
- ข้อมูลเก่าทุกตัวเก็บรหัสเป็น string อยู่แล้ว → **ไม่ต้อง migrate**
- เอา enum ออกแล้ว schema จะไม่กันค่าผิด → ทุกทางเขียนต้องผ่าน `departmentExists`
- Cache 60 วิ: ถ้าในอนาคตมีหลาย process ต้องคิดเรื่องล้าง cache ข้ามเครื่อง (ตอนนี้ backend มีตัวเดียว)
- commit ลง branch ใหม่ `task/050-departments` แตกจาก `task/048-server-package` (มี 046/047/048/383e4fe อยู่แล้ว)
