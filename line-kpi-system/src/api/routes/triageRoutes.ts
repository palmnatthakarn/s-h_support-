import { Router, Request, Response } from 'express';
import { Types } from 'mongoose';
import { CustomerGroup } from '../../models/CustomerGroup';
import { Department } from '../../models/Department';
import { TriageSuggestion, getTriageSettings } from '../../models/TriageSuggestion';
import { pushTextToGroup } from '../../services/LinePush';
import { HttpError, appendMessages, createTask, isAdmin, isHeadOf, type Actor } from '../../services/TaskService';
import { runTriage } from '../../services/TriageService';
import { isActiveDepartment, isDepartment } from '../../types/tasks';

/**
 * AI triage inbox (task 040) — /api/v1/tasks/triage, mounted inside taskRoutes (actor is resolved there).
 * Heads decide for their departments; admins for all, including suggestions with no department.
 */
const router = Router();

const actor = (req: Request) => req.taskActor!;
/** ตั้งค่าทีม (บทบาท/ฝ่าย/SLA/ชีต/AI คัดแยก): superadmin or the `team-settings` permission */
const canManageTeam = (req: Request) => !!req.adminUser && (req.adminUser.isSuperAdmin || req.adminUser.permissions.includes('team-settings'));
const isDecider = (a: Actor) => isAdmin(a) || a.role === 'head';

/** Which pending suggestions this person sees */
function visible(a: Actor): Record<string, unknown> {
  if (isAdmin(a)) return {};
  if (a.role !== 'head') return { _id: null }; // nothing
  return { department: { $in: a.departments } };
}

async function loadPending(id: string) {
  if (!Types.ObjectId.isValid(id)) throw new HttpError(400, 'รหัสรายการไม่ถูกต้อง');
  const s = await TriageSuggestion.findById(id);
  if (!s) throw new HttpError(404, 'ไม่พบรายการ');
  if (s.status !== 'pending') throw new HttpError(409, 'รายการนี้มีคนตัดสินแล้ว');
  return s;
}

// GET /triage/count — badge on the board
router.get('/count', async (req: Request, res: Response) => {
  const a = actor(req);
  if (!isDecider(a)) { res.json({ count: 0 }); return; }
  res.json({ count: await TriageSuggestion.countDocuments({ status: 'pending', ...visible(a) }) });
});

// GET /triage — pending suggestions with their messages
router.get('/', async (req: Request, res: Response) => {
  const a = actor(req);
  if (!isDecider(a)) throw new HttpError(403, 'ดูรายการรอคัดแยกได้เฉพาะหัวหน้าฝ่ายและผู้ดูแล');
  const rows = await TriageSuggestion.find({ status: 'pending', ...visible(a) })
    .sort({ createdAt: 1 }).limit(100)
    .populate('customerGroupId', 'name')
    .populate('appendToTaskId', 'no title department status')
    .populate({ path: 'messageIds', select: 'senderDisplayName senderType messageType textContent timestamp mediaId', populate: { path: 'mediaId', select: 'data url mimeType' } })
    .lean();
  res.json(rows);
});

// POST /triage/:id/accept { department, categoryCode, title, description, priority, ownerId? } → new task
router.post('/:id/accept', async (req: Request, res: Response) => {
  const a = actor(req);
  const s = await loadPending(req.params.id);
  const b = req.body ?? {};
  const dept = b.department;
  if (!isActiveDepartment(dept)) throw new HttpError(400, 'เลือกฝ่าย (ฝ่ายที่เปิดใช้งาน)');
  if (!isHeadOf(a, dept)) throw new HttpError(403, 'ยืนยันได้เฉพาะหัวหน้าฝ่ายนั้นหรือผู้ดูแล');
  // Lock the suggestion first so two heads cannot create two tasks
  const lock = await TriageSuggestion.updateOne({ _id: s._id, status: 'pending' }, { $set: { status: 'accepted' } });
  if (!lock.modifiedCount) throw new HttpError(409, 'รายการนี้มีคนตัดสินแล้ว');
  try {
    const t = await createTask(a, {
      department: dept, title: b.title ?? s.title, description: b.description ?? s.summary,
      categoryCode: b.categoryCode ?? '', priority: b.priority ?? s.priority, ownerId: b.ownerId,
      messageIds: s.messageIds.map(String),
    });
    await s.updateOne({
      status: 'accepted', taskId: t._id, decidedBy: a.id, decidedByName: a.name, decidedAt: new Date(),
      finalDepartment: dept, edited: dept !== s.department || String(b.categoryCode ?? '') !== s.categoryCode,
    });
    res.status(201).json({ id: String(t._id), no: t.no });
  } catch (e) {
    await TriageSuggestion.updateOne({ _id: s._id }, { $set: { status: 'pending' } });
    throw e;
  }
});

// POST /triage/:id/append { taskId } → messages go into an existing open task
router.post('/:id/append', async (req: Request, res: Response) => {
  const a = actor(req);
  const s = await loadPending(req.params.id);
  const taskId = String(req.body?.taskId ?? s.appendToTaskId ?? '');
  if (!Types.ObjectId.isValid(taskId)) throw new HttpError(400, 'เลือกงานที่จะต่อท้าย');
  const lock = await TriageSuggestion.updateOne({ _id: s._id, status: 'pending' }, { $set: { status: 'appended' } });
  if (!lock.modifiedCount) throw new HttpError(409, 'รายการนี้มีคนตัดสินแล้ว');
  try {
    if (!isDecider(a)) throw new HttpError(403, 'ไม่มีสิทธิ์');
    const t = await appendMessages(a, taskId, s.messageIds, s.summary);
    await s.updateOne({
      status: 'appended', taskId: t._id, decidedBy: a.id, decidedByName: a.name, decidedAt: new Date(),
      finalDepartment: t.department, edited: t.department !== s.department,
    });
    res.json({ id: String(t._id), no: t.no });
  } catch (e) {
    await TriageSuggestion.updateOne({ _id: s._id }, { $set: { status: 'pending' } });
    throw e;
  }
});

// POST /triage/:id/reject — not a task
router.post('/:id/reject', async (req: Request, res: Response) => {
  const a = actor(req);
  const s = await loadPending(req.params.id);
  if (!(isAdmin(a) || (s.department && isHeadOf(a, s.department)))) throw new HttpError(403, 'ไม่มีสิทธิ์');
  const r = await TriageSuggestion.updateOne(
    { _id: s._id, status: 'pending' },
    { $set: { status: 'rejected', decidedBy: a.id, decidedByName: a.name, decidedAt: new Date(), finalDepartment: null } },
  );
  if (!r.modifiedCount) throw new HttpError(409, 'รายการนี้มีคนตัดสินแล้ว');
  res.json({ ok: true });
});

// ---- settings (team managers) ----

router.get('/settings', async (req: Request, res: Response) => {
  if (!canManageTeam(req)) throw new HttpError(403, 'ตั้งค่าได้เฉพาะผู้มีสิทธิ์ตั้งค่าทีม');
  const [s, groups] = await Promise.all([
    getTriageSettings(),
    CustomerGroup.find({ isActive: true }).select('name').sort({ name: 1 }).lean(),
  ]);
  res.json({
    enabled: s.enabled, mode: s.mode, quietMinutes: s.quietMinutes, autoConfidence: s.autoConfidence,
    appBaseUrl: s.appBaseUrl, lastRunAt: s.lastRunAt, lastRunNote: s.lastRunNote,
    groups: groups.map((g) => ({ id: String(g._id), name: g.name })),
  });
});

router.put('/settings', async (req: Request, res: Response) => {
  if (!canManageTeam(req)) throw new HttpError(403, 'ตั้งค่าได้เฉพาะผู้มีสิทธิ์ตั้งค่าทีม');
  const b = req.body ?? {};
  const set: Record<string, unknown> = {};
  if (b.enabled !== undefined) set.enabled = b.enabled === true;
  if (b.mode !== undefined) {
    if (b.mode !== 'suggest' && b.mode !== 'auto') throw new HttpError(400, 'โหมดไม่ถูกต้อง');
    set.mode = b.mode;
  }
  if (b.quietMinutes !== undefined) {
    const v = Number(b.quietMinutes);
    if (!Number.isInteger(v) || v < 1 || v > 60) throw new HttpError(400, 'เวลารอต้องเป็น 1–60 นาที');
    set.quietMinutes = v;
  }
  if (b.autoConfidence !== undefined) {
    const v = Number(b.autoConfidence);
    if (!(v >= 0.5 && v <= 1)) throw new HttpError(400, 'เกณฑ์ความมั่นใจต้องอยู่ระหว่าง 50–100%');
    set.autoConfidence = v;
  }
  if (b.appBaseUrl !== undefined) {
    const u = String(b.appBaseUrl).trim();
    if (u && !/^https?:\/\/[^\s]+$/i.test(u)) throw new HttpError(400, 'URL ต้องขึ้นต้นด้วย http:// หรือ https://');
    set.appBaseUrl = u.replace(/\/+$/, '');
  }
  const s = await getTriageSettings();
  await s.updateOne({ $set: set });
  res.json({ ok: true });
});

// GET /triage/stats?days=30 — how often people agree with the AI
router.get('/stats', async (req: Request, res: Response) => {
  if (!canManageTeam(req)) throw new HttpError(403, 'ดูได้เฉพาะผู้มีสิทธิ์ตั้งค่าทีม');
  const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
  const since = new Date(Date.now() - days * 86_400_000);
  const [byStatus, decided, tokens] = await Promise.all([
    TriageSuggestion.aggregate<{ _id: string; n: number }>([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: { $cond: [{ $eq: ['$status', 'skipped'] }, { $concat: ['skipped:', '$skipReason'] }, '$status'] }, n: { $sum: 1 } } },
    ]),
    TriageSuggestion.aggregate<{ _id: null; agreed: number; edited: number; rejected: number }>([
      { $match: { createdAt: { $gte: since }, decidedBy: { $ne: null } } },
      { $group: {
        _id: null,
        agreed: { $sum: { $cond: [{ $and: [{ $in: ['$status', ['accepted', 'appended']] }, { $eq: ['$edited', false] }] }, 1, 0] } },
        edited: { $sum: { $cond: ['$edited', 1, 0] } },
        rejected: { $sum: { $cond: [{ $eq: ['$status', 'rejected'] }, 1, 0] } },
      } },
    ]),
    TriageSuggestion.aggregate<{ _id: null; calls: number; prompt: number; completion: number }>([
      { $match: { createdAt: { $gte: since }, provider: { $ne: '' } } },
      { $group: { _id: null, calls: { $sum: 1 }, prompt: { $sum: '$promptTokens' }, completion: { $sum: '$completionTokens' } } },
    ]),
  ]);
  res.json({
    days,
    byStatus: Object.fromEntries(byStatus.map((x) => [x._id, x.n])),
    decided: decided[0] ? { agreed: decided[0].agreed, edited: decided[0].edited, rejected: decided[0].rejected } : { agreed: 0, edited: 0, rejected: 0 },
    tokens: tokens[0] ? { calls: tokens[0].calls, prompt: tokens[0].prompt, completion: tokens[0].completion } : { calls: 0, prompt: 0, completion: 0 },
  });
});

// POST /triage/run — run one round now (works while disabled, for testing)
router.post('/run', async (req: Request, res: Response) => {
  if (!canManageTeam(req)) throw new HttpError(403, 'ใช้ได้เฉพาะผู้มีสิทธิ์ตั้งค่าทีม');
  res.json(await runTriage({ force: true }));
});

// POST /triage/test-notify { department } — push a test line to that department's staff group
router.post('/test-notify', async (req: Request, res: Response) => {
  if (!canManageTeam(req)) throw new HttpError(403, 'ใช้ได้เฉพาะผู้มีสิทธิ์ตั้งค่าทีม');
  const code = req.body?.department;
  if (!isDepartment(code)) throw new HttpError(400, 'เลือกฝ่าย');
  const d = await Department.findOne({ code }).lean();
  if (!d?.notifyGroupId) throw new HttpError(400, 'ฝ่ายนี้ยังไม่ได้เลือกกลุ่ม LINE');
  try {
    await pushTextToGroup(d.notifyGroupId, `✅ ทดสอบแจ้งเตือนบอร์ดงาน ฝ่าย${d.name}\nงานใหม่ของฝ่ายจะแจ้งในกลุ่มนี้`);
  } catch (e) {
    throw new HttpError(400, `ส่งไม่สำเร็จ: ${e instanceof Error ? e.message : e}`);
  }
  res.json({ ok: true });
});

export { router as triageRoutes };
