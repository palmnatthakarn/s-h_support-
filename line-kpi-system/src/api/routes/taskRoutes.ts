import { Router, Request, Response, NextFunction } from 'express';
import { Types } from 'mongoose';
import { AdminUser } from '../../models/AdminUser';
import { Department } from '../../models/Department';
import { CustomerGroup } from '../../models/CustomerGroup';
import { Employee } from '../../models/Employee';
import { triageRoutes } from './triageRoutes';
import { sheetRoutes } from './sheetRoutes';
import { IssueCategoryMaster } from '../../models/IssueCategoryMaster';
import {
  HttpError, addNote, assignTask, cancelTask, claimTask, closeTask, createTask, editTask, getTask, listTasks,
  reopenTask, resolveActor, transferTask, transitionTask, type Actor,
} from '../../services/TaskService';
import { Task } from '../../models/Task';
import { DEPARTMENT_SORT, refreshDepartments } from '../../services/Departments';
import {
  DEFAULT_DEPARTMENTS, DEPARTMENT_CODE_RE, DEPARTMENT_COLORS, OPEN_STATUSES, TASK_ROLES, isDepartment, type TaskRole,
} from '../../types/tasks';

/**
 * Task board — /api/v1/tasks (API key + JWT + permission `tasks`, set in router.ts).
 * Who may do what inside the board is the user's task role and departments (TaskService).
 */
const router = Router();

declare module 'express-serve-static-core' {
  interface Request {
    taskActor?: Actor;
  }
}

router.use(async (req: Request, _res: Response, next: NextFunction) => {
  req.taskActor = await resolveActor(req.adminUser);
  next();
});

const actor = (req: Request) => req.taskActor!;
/** Team and SLA settings: superadmin or the `users` permission */
/** ตั้งค่าทีม (บทบาท/ฝ่าย/SLA/ชีต/AI คัดแยก): superadmin or the `team-settings` permission */
const canManageTeam = (req: Request) => !!req.adminUser && (req.adminUser.isSuperAdmin || req.adminUser.permissions.includes('team-settings'));

// GET /api/v1/tasks/meta — who I am, departments + SLA, people, categories
router.get('/meta', async (req: Request, res: Response) => {
  const [departments, staff, categories] = await Promise.all([
    Department.find().sort(DEPARTMENT_SORT).lean(),
    AdminUser.find({ isActive: true }).select('displayName isSuperAdmin taskRole departments').sort({ displayName: 1 }).lean(),
    IssueCategoryMaster.find({ isActive: true, code: { $exists: true, $ne: '' } }).select('code name department').sort({ code: 1 }).lean(),
  ]);
  res.json({
    me: { ...actor(req), canManageTeam: canManageTeam(req) },
    departments: departments.map((d) => ({
      code: d.code, name: d.name, acceptMin: d.acceptMin, responseMin: d.responseMin, resolveMin: d.resolveMin,
      notifyGroupId: d.notifyGroupId ? String(d.notifyGroupId) : '',
      isActive: d.isActive !== false, color: d.color ?? '', aiHint: d.aiHint ?? '', order: d.order ?? 100,
    })),
    staff: staff.map((s) => ({
      id: String(s._id), name: s.displayName,
      role: (s.isSuperAdmin ? 'admin' : s.taskRole ?? 'viewer') as TaskRole,
      departments: s.departments ?? [],
    })),
    categories: categories.map((c) => ({ code: c.code, name: c.name, department: c.department })),
  });
});

// GET /api/v1/tasks?department=&scope=open|all&mine=1&q=
router.get('/', async (req: Request, res: Response) => {
  const { department, scope, ended, mine, q } = req.query as Record<string, string | undefined>;
  res.json(await listTasks(actor(req), { department, scope, ended, mine: mine === '1', q }));
});

// ---- Team settings (must come before /:id) ----

// GET /api/v1/tasks/team — every active user with task role, departments and linked employee
router.get('/team', async (req: Request, res: Response) => {
  if (!canManageTeam(req)) throw new HttpError(403, 'ตั้งค่าทีมได้เฉพาะผู้มีสิทธิ์ตั้งค่าทีม');
  const [users, employees] = await Promise.all([
    AdminUser.find().select('username displayName isSuperAdmin isActive taskRole departments employeeId').sort({ displayName: 1 }).lean(),
    Employee.find({ isActive: true }).select('name employeeCode department').sort({ name: 1 }).lean(),
  ]);
  res.json({
    users: users.map((u) => ({
      id: String(u._id), username: u.username, name: u.displayName, isSuperAdmin: u.isSuperAdmin, isActive: u.isActive,
      role: u.taskRole ?? 'viewer', departments: u.departments ?? [], employeeId: u.employeeId ? String(u.employeeId) : '',
    })),
    employees: employees.map((e) => ({ id: String(e._id), name: e.name, employeeCode: e.employeeCode, department: e.department ?? '' })),
  });
});

// PUT /api/v1/tasks/team/:userId { role, departments, employeeId }
router.put('/team/:userId', async (req: Request, res: Response) => {
  if (!canManageTeam(req)) throw new HttpError(403, 'ตั้งค่าทีมได้เฉพาะผู้มีสิทธิ์ตั้งค่าทีม');
  if (!Types.ObjectId.isValid(req.params.userId)) throw new HttpError(400, 'รหัสผู้ใช้ไม่ถูกต้อง');
  const { role, departments, employeeId } = req.body as { role?: unknown; departments?: unknown; employeeId?: unknown };
  const set: Record<string, unknown> = {};
  if (role !== undefined) {
    if (!TASK_ROLES.includes(role as TaskRole)) throw new HttpError(400, 'บทบาทไม่ถูกต้อง');
    set.taskRole = role;
  }
  if (departments !== undefined) {
    if (!Array.isArray(departments) || !departments.every(isDepartment)) throw new HttpError(400, 'ฝ่ายไม่ถูกต้อง');
    set.departments = [...new Set(departments)];
  }
  if (employeeId !== undefined) {
    if (employeeId === '' || employeeId === null) set.employeeId = null;
    else if (typeof employeeId === 'string' && Types.ObjectId.isValid(employeeId) && (await Employee.exists({ _id: employeeId }))) set.employeeId = employeeId;
    else throw new HttpError(400, 'ไม่พบพนักงาน');
  }
  const r = await AdminUser.updateOne({ _id: req.params.userId }, { $set: set });
  if (!r.matchedCount) throw new HttpError(404, 'ไม่พบผู้ใช้');
  res.json({ ok: true });
});

/** Checks the editable department fields in a body (task 050); only the ones present are returned. */
async function departmentFields(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const set: Record<string, unknown> = {};
  if (body.name !== undefined) {
    const n = String(body.name).trim().slice(0, 50);
    if (!n) throw new HttpError(400, 'ใส่ชื่อฝ่าย');
    set.name = n;
  }
  for (const k of ['acceptMin', 'responseMin', 'resolveMin'] as const) {
    if (body[k] === undefined) continue;
    const v = Number(body[k]);
    if (!Number.isInteger(v) || v < 1 || v > 100_000) throw new HttpError(400, 'เวลา SLA ต้องเป็นจำนวนนาทีเต็ม 1 ขึ้นไป');
    set[k] = v;
  }
  // Staff LINE group for new-task alerts (task 040); '' = none
  if (body.notifyGroupId !== undefined) {
    const g = body.notifyGroupId;
    if (g === '' || g === null) set.notifyGroupId = null;
    else if (typeof g === 'string' && Types.ObjectId.isValid(g) && (await CustomerGroup.exists({ _id: g }))) set.notifyGroupId = g;
    else throw new HttpError(400, 'ไม่พบกลุ่ม LINE');
  }
  if (body.color !== undefined) {
    const c = String(body.color ?? '');
    if (c && !DEPARTMENT_COLORS.includes(c as never)) throw new HttpError(400, 'สีไม่ถูกต้อง');
    set.color = c;
  }
  if (body.aiHint !== undefined) set.aiHint = String(body.aiHint ?? '').trim().slice(0, 300);
  if (body.order !== undefined) {
    const o = Number(body.order);
    if (!Number.isInteger(o) || o < 0 || o > 999) throw new HttpError(400, 'ลำดับต้องเป็นเลข 0–999');
    set.order = o;
  }
  return set;
}

// POST /api/v1/tasks/departments { code, name, acceptMin, responseMin, resolveMin, color, aiHint, order } — add a department
router.post('/departments', async (req: Request, res: Response) => {
  if (!canManageTeam(req)) throw new HttpError(403, 'เพิ่มฝ่ายได้เฉพาะผู้มีสิทธิ์ตั้งค่าทีม');
  const body = (req.body ?? {}) as Record<string, unknown>;
  const code = String(body.code ?? '').trim().toUpperCase();
  if (!DEPARTMENT_CODE_RE.test(code)) throw new HttpError(400, 'รหัสฝ่ายต้องเป็นภาษาอังกฤษตัวใหญ่/ตัวเลข 2–10 ตัว ขึ้นต้นด้วยตัวอักษร เช่น HR');
  if (await Department.exists({ code })) throw new HttpError(409, `มีฝ่ายรหัส ${code} อยู่แล้ว`);
  const cs = DEFAULT_DEPARTMENTS.find((d) => d.code === 'CS')!;
  const top = await Department.findOne().sort({ order: -1 }).select('order').lean();
  const doc: Record<string, unknown> = {
    code, acceptMin: cs.acceptMin, responseMin: cs.responseMin, resolveMin: cs.resolveMin, order: (top?.order ?? 0) + 1,
    ...(await departmentFields(body)),
  };
  if (!doc.name) throw new HttpError(400, 'ใส่ชื่อฝ่าย');
  try {
    await Department.create(doc);
  } catch (e) {
    if ((e as { code?: number }).code === 11000) throw new HttpError(409, `มีฝ่ายรหัส ${code} อยู่แล้ว`);
    throw e;
  }
  await refreshDepartments();
  res.status(201).json({ ok: true, code });
});

// PUT /api/v1/tasks/departments/:code { name, acceptMin, responseMin, resolveMin, notifyGroupId, color, aiHint, order, isActive }
router.put('/departments/:code', async (req: Request, res: Response) => {
  if (!canManageTeam(req)) throw new HttpError(403, 'ตั้งค่า SLA ได้เฉพาะผู้มีสิทธิ์ตั้งค่าทีม');
  const code = req.params.code;
  if (!(await Department.exists({ code }))) throw new HttpError(404, 'ไม่พบฝ่าย');
  const body = (req.body ?? {}) as Record<string, unknown>;
  const set = await departmentFields(body);
  if (body.isActive !== undefined) {
    const on = body.isActive === true;
    if (!on) {
      // close only an empty queue: open work would be stuck in a department nobody can pick any more
      const open = await Task.countDocuments({ department: code, status: { $in: OPEN_STATUSES } });
      if (open) throw new HttpError(400, `ปิดฝ่ายไม่ได้ ยังมีงานค้าง ${open} งาน — ปิดหรือส่งต่องานเหล่านั้นก่อน`);
      const others = await Department.countDocuments({ code: { $ne: code }, isActive: { $ne: false } });
      if (!others) throw new HttpError(400, 'ต้องเหลือฝ่ายที่เปิดใช้งานอย่างน้อย 1 ฝ่าย');
    }
    set.isActive = on;
  }
  await Department.updateOne({ code }, { $set: set });
  await refreshDepartments();
  res.json({ ok: true });
});

// AI triage inbox + settings (task 040)
router.use('/triage', triageRoutes);
// Google Sheet sources (task 041)
router.use('/sheets', sheetRoutes);

// ---- Tasks ----

// POST /api/v1/tasks
router.post('/', async (req: Request, res: Response) => {
  const t = await createTask(actor(req), req.body ?? {});
  res.status(201).json({ id: String(t._id), no: t.no });
});

// GET /api/v1/tasks/:id — task + attached messages + history
router.get('/:id', async (req: Request, res: Response) => {
  res.json(await getTask(actor(req), req.params.id));
});

// PATCH /api/v1/tasks/:id { title?, description?, categoryCode?, priority?, version }
router.patch('/:id', async (req: Request, res: Response) => {
  const b = req.body ?? {};
  await editTask(actor(req), req.params.id, b, b.version);
  res.json({ ok: true });
});

router.post('/:id/claim', async (req: Request, res: Response) => {
  await claimTask(actor(req), req.params.id);
  res.json({ ok: true });
});
router.post('/:id/assign', async (req: Request, res: Response) => {
  const b = req.body ?? {};
  await assignTask(actor(req), req.params.id, b.userId, b.version);
  res.json({ ok: true });
});
router.post('/:id/transition', async (req: Request, res: Response) => {
  const b = req.body ?? {};
  await transitionTask(actor(req), req.params.id, b.to, b.version, b.reason);
  res.json({ ok: true });
});
router.post('/:id/close', async (req: Request, res: Response) => {
  const b = req.body ?? {};
  await closeTask(actor(req), req.params.id, b.note, b.version);
  res.json({ ok: true });
});
router.post('/:id/reopen', async (req: Request, res: Response) => {
  const b = req.body ?? {};
  await reopenTask(actor(req), req.params.id, b.reason, b.version);
  res.json({ ok: true });
});
router.post('/:id/transfer', async (req: Request, res: Response) => {
  const b = req.body ?? {};
  await transferTask(actor(req), req.params.id, b.department, b.reason, b.version);
  res.json({ ok: true });
});
router.post('/:id/cancel', async (req: Request, res: Response) => {
  const b = req.body ?? {};
  await cancelTask(actor(req), req.params.id, b.reason, b.version);
  res.json({ ok: true });
});
router.post('/:id/notes', async (req: Request, res: Response) => {
  await addNote(actor(req), req.params.id, (req.body ?? {}).note);
  res.status(201).json({ ok: true });
});

// HttpError → its status and Thai message; anything else goes to the app's error handler
router.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  next(err);
});

export { router as taskRoutes };
