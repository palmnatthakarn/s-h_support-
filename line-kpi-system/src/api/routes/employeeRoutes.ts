import { Router, Request, Response } from 'express';
import { Types } from 'mongoose';
import bcrypt from 'bcryptjs';
import { Employee } from '../../models/Employee';
import { Message } from '../../models/Message';
import { CustomerGroup } from '../../models/CustomerGroup';
import { AssistantPasswordView, type AssistantPasswordViewOutcome } from '../../models/AssistantPasswordView';
import { AdminUser, getEffectivePermissions } from '../../models/AdminUser';
import { PermissionGroup } from '../../models/PermissionGroup';
import { readOptionalAdmin } from '../middleware/jwtAuth';
import { canStoreViewablePassword, decryptPassword, encryptPassword } from '../../services/assistantPasswordCrypto';
import { masterIdCache } from '../../services/MasterIdCache';
import { reclassifyEmployeeMessages } from '../../services/EmployeeReclassifier';

const router = Router();

// GET /api/v1/employees
router.get('/', async (_req: Request, res: Response) => {
  const employees = await Employee.find().sort({ createdAt: -1 }).lean();
  res.json(employees);
});

// GET /api/v1/employees/candidates?days=90
// "ซิงค์จากแชท": everyone who wrote in a LINE group and is not an employee yet, with the groups
// they wrote in. likelyStaff = name has the company prefix or they write in 2+ customer groups.
router.get('/candidates', async (req: Request, res: Response) => {
  const days = Math.min(Math.max(Number(req.query.days) || 90, 1), 365);
  const since = new Date(Date.now() - days * 86_400_000);
  const staffIds = await Employee.distinct('lineUserId');
  const rows = await Message.aggregate<{
    _id: string; name: string; count: number; lastAt: Date; groupIds: Types.ObjectId[];
  }>([
    { $match: { timestamp: { $gte: since }, lineUserId: { $nin: staffIds, $exists: true, $ne: '' } } },
    { $sort: { timestamp: 1 } },
    { $group: { _id: '$lineUserId', name: { $last: '$senderDisplayName' }, count: { $sum: 1 }, lastAt: { $max: '$timestamp' }, groupIds: { $addToSet: '$customerGroupId' } } },
    { $sort: { lastAt: -1 } },
    { $limit: 500 },
  ]);
  const groups = await CustomerGroup.find({ _id: { $in: rows.flatMap((r) => r.groupIds) } }).select('name').lean();
  const groupName = new Map(groups.map((g) => [String(g._id), g.name]));
  res.json(rows.map((r) => {
    const name = r.name || '(ไม่ทราบชื่อ)';
    return {
      lineUserId: r._id,
      name,
      messageCount: r.count,
      lastAt: r.lastAt,
      groups: r.groupIds.map((id) => ({ _id: String(id), name: groupName.get(String(id)) ?? '?' })),
      likelyStaff: /^s@h/i.test(name) || r.groupIds.length >= 2,
    };
  }));
});

// POST /api/v1/employees/bulk { items: [{ lineUserId, name, department? }] }
// Adds the people ticked in "ซิงค์จากแชท": next free EMP code, the groups they wrote in, and
// today's messages re-labelled as staff. Already-employees are skipped.
router.post('/bulk', async (req: Request, res: Response) => {
  const items = (req.body as { items?: unknown }).items;
  if (!Array.isArray(items) || !items.length || items.length > 100) {
    res.status(400).json({ error: 'items (1-100) required' });
    return;
  }
  const codes = await Employee.find({ employeeCode: /^EMP\d+$/ }).select('employeeCode').lean();
  let next = codes.reduce((mx, e) => Math.max(mx, Number(e.employeeCode.slice(3)) || 0), 0) + 1;
  const created: { _id: unknown; name: string; employeeCode: string }[] = [];
  const skipped: string[] = [];
  for (const raw of items as { lineUserId?: unknown; name?: unknown; department?: unknown }[]) {
    const lineUserId = typeof raw?.lineUserId === 'string' ? raw.lineUserId.trim() : '';
    const name = typeof raw?.name === 'string' ? raw.name.trim().slice(0, 100) : '';
    const department = typeof raw?.department === 'string' ? raw.department.trim().slice(0, 50) : '';
    if (!/^U[0-9a-f]{32}$/.test(lineUserId) || !name || (await Employee.exists({ lineUserId }))) {
      skipped.push(name || lineUserId);
      continue;
    }
    const groupIds = await Message.distinct('customerGroupId', { lineUserId });
    let employeeCode = `EMP${String(next++).padStart(3, '0')}`;
    while (await Employee.exists({ employeeCode })) employeeCode = `EMP${String(next++).padStart(3, '0')}`;
    const emp = await Employee.create({ lineUserId, name, employeeCode, department: department || undefined, assignedGroupIds: groupIds });
    created.push({ _id: emp._id, name, employeeCode });
    reclassifyEmployeeMessages(lineUserId, emp._id as Types.ObjectId).catch((err) =>
      console.warn('[employeeRoutes] bulk reclassify failed:', err)
    );
  }
  if (created.length) await masterIdCache.refresh();
  res.status(201).json({ created, skipped });
});

// GET /api/v1/employees/:id
router.get('/:id', async (req: Request, res: Response) => {
  const emp = await Employee.findById(req.params.id).lean();
  if (!emp) { res.status(404).json({ error: 'Not found' }); return; }
  res.json(emp);
});

// POST /api/v1/employees
router.post('/', async (req: Request, res: Response) => {
  const { lineUserId, name, employeeCode, department, assignedGroupIds } = req.body as {
    lineUserId: string;
    name: string;
    employeeCode: string;
    department?: string;
    assignedGroupIds?: string[];
  };

  if (!lineUserId || !name || !employeeCode) {
    res.status(400).json({ error: 'lineUserId, name, and employeeCode are required' });
    return;
  }

  const emp = await Employee.create({ lineUserId, name, employeeCode, department, assignedGroupIds });
  await masterIdCache.refresh();
  // Re-classify messages (30 วัน) ที่อาจถูกเก็บเป็น 'customer' ขณะที่ยังไม่มีพนักงานนี้ในระบบ
  reclassifyEmployeeMessages(lineUserId, emp._id as Types.ObjectId).catch((err) =>
    console.warn('[employeeRoutes] reclassify failed:', err)
  );
  res.status(201).json(emp);
});

const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;
const MIN_PASSWORD_LENGTH = 8;
// bcrypt reads only the first 72 bytes; a longer password would be silently cut.
const MAX_PASSWORD_BYTES = 72;

// PUT /api/v1/employees/:id/assistant-login
// Sets the AI assistant app login. Body: { username?, password?, enabled? } (each optional).
// Login can be turned on only when the employee has both a username and a password.
router.put('/:id/assistant-login', async (req: Request, res: Response) => {
  const { username, password, enabled } = (req.body ?? {}) as {
    username?: unknown;
    password?: unknown;
    enabled?: unknown;
  };

  const emp = await Employee.findById(req.params.id).select('+assistantPasswordHash');
  if (!emp) { res.status(404).json({ error: 'Not found' }); return; }

  if (username !== undefined) {
    const u = typeof username === 'string' ? username.trim().toLowerCase() : '';
    if (!USERNAME_RE.test(u)) {
      res.status(400).json({ error: 'ชื่อผู้ใช้ต้องยาว 3-32 ตัว ใช้ได้เฉพาะ a-z 0-9 . _ -' });
      return;
    }
    const taken = await Employee.exists({ assistantUsername: u, _id: { $ne: emp._id } });
    if (taken) { res.status(409).json({ error: 'ชื่อผู้ใช้นี้มีพนักงานคนอื่นใช้แล้ว' }); return; }
    emp.assistantUsername = u;
  }

  if (password !== undefined) {
    if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
      res.status(400).json({ error: `รหัสผ่านต้องยาวอย่างน้อย ${MIN_PASSWORD_LENGTH} ตัวอักษร` });
      return;
    }
    if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
      res.status(400).json({ error: `รหัสผ่านยาวเกินไป (สูงสุด ${MAX_PASSWORD_BYTES} ไบต์ ประมาณ ${MAX_PASSWORD_BYTES} ตัวอักษรภาษาอังกฤษ)` });
      return;
    }
    emp.assistantPasswordHash = await bcrypt.hash(password, 12);
    emp.assistantPasswordSetAt = new Date();
    // Viewable copy for managers; without a key, drop any old copy so it never shows a stale password.
    const enc = encryptPassword(password);
    if (enc) emp.assistantPasswordEnc = enc;
    else emp.set('assistantPasswordEnc', undefined);
  }

  if (enabled !== undefined) {
    if (typeof enabled !== 'boolean') { res.status(400).json({ error: 'enabled must be true or false' }); return; }
    if (enabled && (!emp.assistantUsername || !emp.assistantPasswordHash)) {
      res.status(400).json({ error: 'ต้องตั้งชื่อผู้ใช้และรหัสผ่านก่อนเปิดสิทธิ์' });
      return;
    }
    emp.assistantLoginEnabled = enabled;
  }

  try {
    await emp.save();
  } catch (err) {
    if ((err as { code?: number }).code === 11000) {
      res.status(409).json({ error: 'ชื่อผู้ใช้นี้มีพนักงานคนอื่นใช้แล้ว' });
      return;
    }
    throw err;
  }

  const out = emp.toObject();
  delete out.assistantPasswordHash;
  delete out.assistantPasswordEnc;
  res.json(out);
});

// GET /api/v1/employees/:id/assistant-login/password
// Shows the saved assistant password to a signed-in manager. The token only identifies the manager:
// the account is re-read from the DB on every call, so a deactivated or demoted manager is refused at
// once (a JWT carries a permission snapshot valid for days). The API key alone is never enough, so the
// assistant app cannot read passwords. Every attempt, allowed or not, is logged.
router.get('/:id/assistant-login/password', async (req: Request, res: Response) => {
  res.set('Cache-Control', 'no-store');
  const employeeId = req.params.id;
  if (!Types.ObjectId.isValid(employeeId)) { res.status(400).json({ error: 'Invalid id' }); return; }

  const token = readOptionalAdmin(req);
  // A signed token is trusted only to name an AdminUser id: anything but an ObjectId string (an object
  // would become a query operator, a bad string a CastError) is treated as no account.
  const sub: unknown = token?.sub;
  const subId = typeof sub === 'string' && Types.ObjectId.isValid(sub) ? sub : null;
  const user = subId ? await AdminUser.findById(subId) : null;
  const log = (outcome: AssistantPasswordViewOutcome, employeeName?: string) =>
    AssistantPasswordView.create({
      employeeId,
      employeeName,
      outcome,
      adminId: user ? String(user._id) : subId ?? undefined,
      viewedBy: user?.username ?? (typeof token?.username === 'string' ? token.username : undefined),
      ip: req.ip,
      viewedAt: new Date(),
    });

  let allowed = false;
  if (user && user.isActive) {
    const group = user.groupId ? await PermissionGroup.findById(user.groupId) : null;
    allowed = user.isSuperAdmin || getEffectivePermissions(user, group).includes('employees');
  }
  if (!allowed) {
    await log('denied');
    res.status(403).json({ error: 'ต้องเข้าสู่ระบบด้วยบัญชีที่มีสิทธิ์จัดการพนักงาน' });
    return;
  }
  if (!canStoreViewablePassword()) {
    await log('no_key');
    res.status(503).json({ error: 'ยังไม่ได้ตั้งค่า ASSISTANT_PASSWORD_KEY ให้ backend จึงดูรหัสผ่านย้อนหลังไม่ได้' });
    return;
  }
  const emp = await Employee.findById(employeeId).select('+assistantPasswordEnc name');
  if (!emp) { await log('not_found'); res.status(404).json({ error: 'Not found' }); return; }
  const plain = emp.assistantPasswordEnc ? decryptPassword(emp.assistantPasswordEnc) : null;
  if (plain === null) {
    await log('no_copy', emp.name);
    res.status(404).json({ error: 'ไม่มีรหัสที่ดูย้อนหลังได้ (ตั้งไว้ก่อนเปิดระบบดูรหัส) ตั้งรหัสใหม่หนึ่งครั้งแล้วจะดูได้' });
    return;
  }
  // Logged before the password leaves; if the log write fails, nothing is shown.
  await log('shown', emp.name);
  res.json({ password: plain });
});

// DELETE /api/v1/employees/:id/assistant-login
// Removes the AI assistant login (username, password, switch). The employee record stays and the
// username becomes free for another employee.
router.delete('/:id/assistant-login', async (req: Request, res: Response) => {
  const emp = await Employee.findByIdAndUpdate(
    req.params.id,
    {
      $unset: { assistantUsername: 1, assistantPasswordHash: 1, assistantPasswordEnc: 1, assistantPasswordSetAt: 1 },
      $set: { assistantLoginEnabled: false },
    },
    { new: true }
  );
  if (!emp) { res.status(404).json({ error: 'Not found' }); return; }
  res.json(emp);
});

const EDITABLE_FIELDS = ['lineUserId', 'name', 'employeeCode', 'department', 'assignedGroupIds', 'isActive'] as const;

// PUT /api/v1/employees/:id
router.put('/:id', async (req: Request, res: Response) => {
  // Only these fields can change here. Anything else, including update operators like `$set` and
  // dotted paths, is dropped, so the assistant login fields change only through /:id/assistant-login.
  const input = (req.body ?? {}) as Record<string, unknown>;
  const body: Record<string, unknown> = {};
  for (const f of EDITABLE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(input, f)) body[f] = input[f];
  }
  const emp = await Employee.findByIdAndUpdate(req.params.id, body, { new: true, runValidators: true });
  if (!emp) { res.status(404).json({ error: 'Not found' }); return; }
  await masterIdCache.refresh();
  // Re-classify ในกรณีที่ cache ล้าหลัง หรือ lineUserId เพิ่งถูกแก้ไข
  reclassifyEmployeeMessages(emp.lineUserId, emp._id as Types.ObjectId).catch((err) =>
    console.warn('[employeeRoutes] reclassify failed:', err)
  );
  res.json(emp);
});

// DELETE /api/v1/employees/:id  (soft delete)
router.delete('/:id', async (req: Request, res: Response) => {
  const emp = await Employee.findByIdAndUpdate(req.params.id, { isActive: false }, { new: true });
  if (!emp) { res.status(404).json({ error: 'Not found' }); return; }
  await masterIdCache.refresh();
  res.json({ message: 'Deactivated', employee: emp });
});

export { router as employeeRoutes };
