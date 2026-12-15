/**
 * Task board engine (ported from Support Board, rules T01–T10). Every change checks permission,
 * status and the version the caller saw, on the server.
 * - A change is one conditional update ({ _id, version }) and then one TaskEvent. No auto-close (rule 5).
 * - Claim is atomic: only one of two people pressing at once gets the task.
 */
import { Types } from 'mongoose';
import { AdminUser } from '../models/AdminUser';
import { Counter, nextSeq } from '../models/Counter';
import { IssueCategoryMaster } from '../models/IssueCategoryMaster';
import { Message } from '../models/Message';
import { Task, type ITask } from '../models/Task';
import { TaskEvent, type TaskEventKind } from '../models/TaskEvent';
import {
  ACTIVE_STATUSES, OPEN_STATUSES, PRIORITIES, TASK_STATUSES, canTransition, isActiveDepartment, isDepartment, needsReason,
  type Department, type Priority, type TaskRole, type TaskStatus,
} from '../types/tasks';
import type { JwtPayload } from '../types/auth';

export class HttpError extends Error {
  constructor(readonly status: 400 | 403 | 404 | 409, message: string) {
    super(message);
  }
}

export interface Actor {
  id: string;
  name: string;
  role: TaskRole;
  departments: Department[];
}

const MAX_EVIDENCE = 50;
const CONFLICT = 'งานถูกแก้โดยคนอื่นแล้ว โหลดใหม่แล้วลองอีกครั้ง';
const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const oid = (v: unknown, what: string) => {
  if (typeof v !== 'string' || !Types.ObjectId.isValid(v)) throw new HttpError(400, `${what} ไม่ถูกต้อง`);
  return new Types.ObjectId(v);
};

// ---------- ผู้ใช้งาน ----------
/** The logged-in admin as a task actor (superadmin = admin). Inactive or unknown users get 403. */
export async function resolveActor(jwt: JwtPayload | undefined): Promise<Actor> {
  if (!jwt) throw new HttpError(403, 'ต้องล็อกอิน');
  const u = await AdminUser.findById(jwt.sub).select('displayName isSuperAdmin isActive taskRole departments').lean();
  if (!u || !u.isActive) throw new HttpError(403, 'บัญชีนี้ใช้งานไม่ได้');
  return {
    id: String(u._id),
    name: u.displayName,
    role: u.isSuperAdmin ? 'admin' : (u.taskRole ?? 'viewer'),
    departments: u.departments ?? [],
  };
}

async function actorById(id: string): Promise<Actor | null> {
  if (!Types.ObjectId.isValid(id)) return null;
  const u = await AdminUser.findById(id).select('displayName isSuperAdmin isActive taskRole departments').lean();
  if (!u || !u.isActive) return null;
  return { id: String(u._id), name: u.displayName, role: u.isSuperAdmin ? 'admin' : (u.taskRole ?? 'viewer'), departments: u.departments ?? [] };
}

// ---------- สิทธิ์ ----------
export const isAdmin = (a: Actor) => a.role === 'admin';
/** Read: admin, someone in the task's department, or its owner */
export const canRead = (a: Actor, t: { department: string; ownerId: unknown }) =>
  isAdmin(a) || a.departments.includes(t.department as Department) || String(t.ownerId ?? '') === a.id;
/** Work in this department (T02): employee/head in the department, or admin */
export const canWork = (a: Actor, dept: string) =>
  isAdmin(a) || ((a.role === 'employee' || a.role === 'head') && a.departments.includes(dept as Department));
/** Head of this department, or admin */
export const isHeadOf = (a: Actor, dept: string) => isAdmin(a) || (a.role === 'head' && a.departments.includes(dept as Department));
const isOwner = (a: Actor, t: ITask) => String(t.ownerId ?? '') === a.id;
const isOwnerOrHead = (a: Actor, t: ITask) => (isOwner(a, t) && canWork(a, t.department)) || isHeadOf(a, t.department);

// ---------- อ่าน ----------
const TASK_POPULATE = [
  { path: 'ownerId', select: 'displayName' },
  { path: 'createdBy', select: 'displayName' },
  { path: 'closedBy', select: 'displayName' },
  { path: 'customerGroupId', select: 'name' },
];

async function load(id: string): Promise<ITask> {
  const t = await Task.findById(oid(id, 'รหัสงาน'));
  if (!t) throw new HttpError(404, 'ไม่พบงาน');
  return t;
}

export interface ListFilter {
  department?: string;
  /** 'open' (default: open + closed in the last 7 days) | 'all' | 'done' (closed + cancelled, newest first) */
  scope?: string;
  /** with scope 'done': 'CLOSED' or 'CANCELLED' only */
  ended?: string;
  mine?: boolean;
  q?: string;
}

const DONE_STATUSES = ['CLOSED', 'CANCELLED'];

export async function listTasks(a: Actor, f: ListFilter = {}) {
  const and: Record<string, unknown>[] = [];
  if (!isAdmin(a)) and.push({ $or: [{ department: { $in: a.departments } }, { ownerId: new Types.ObjectId(a.id) }] });
  if (f.department && isDepartment(f.department)) and.push({ department: f.department });
  if (f.mine) and.push({ ownerId: new Types.ObjectId(a.id) });
  const done = f.scope === 'done';
  if (done) {
    and.push({ status: f.ended && DONE_STATUSES.includes(f.ended) ? f.ended : { $in: DONE_STATUSES } });
  } else if (f.scope !== 'all') {
    and.push({ $or: [{ status: { $in: OPEN_STATUSES } }, { status: 'CLOSED', closedAt: { $gt: new Date(Date.now() - 7 * 86400_000) } }] });
  }
  const q = text(f.q, 100);
  if (q) {
    const no = Number(q.replace(/^#/, ''));
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    and.push({ $or: [{ title: rx }, { description: rx }, ...(Number.isInteger(no) && no > 0 ? [{ no }] : [])] });
  }
  const filter = and.length ? { $and: and } : {};
  if (!done) {
    return Task.find(filter).sort({ firstCustomerAt: 1 }).limit(500).populate(TASK_POPULATE).lean();
  }
  const tasks = await Task.find(filter).sort({ updatedAt: -1 }).limit(300).populate(TASK_POPULATE).lean();
  // how each one ended: the latest close/cancel event (who, when, why)
  const ends = await TaskEvent.aggregate<{ _id: Types.ObjectId; kind: string; at: Date; actorName: string; data: Record<string, unknown> }>([
    { $match: { taskId: { $in: tasks.map((t) => t._id) }, kind: { $in: ['close', 'cancel'] } } },
    { $sort: { at: -1 } },
    { $group: { _id: '$taskId', kind: { $first: '$kind' }, at: { $first: '$at' }, actorName: { $first: '$actorName' }, data: { $first: '$data' } } },
  ]);
  const byTask = new Map(ends.map((e) => [String(e._id), e]));
  return tasks.map((t) => {
    const e = byTask.get(String(t._id));
    return {
      ...t,
      ended: e ? { kind: e.kind, at: e.at, by: e.actorName, text: String(e.data?.reason ?? e.data?.note ?? '') } : null,
    };
  });
}

export async function getTask(a: Actor, id: string) {
  const t = await Task.findById(oid(id, 'รหัสงาน')).populate(TASK_POPULATE).lean();
  if (!t) throw new HttpError(404, 'ไม่พบงาน');
  const ownerId = (t.ownerId as unknown as { _id?: unknown } | null)?._id ?? null;
  if (!canRead(a, { department: t.department, ownerId })) throw new HttpError(403, 'ไม่มีสิทธิ์ดูงานนี้');
  const [messages, events] = await Promise.all([
    Message.find({ _id: { $in: t.messageIds } })
      .select('senderDisplayName senderType messageType textContent mediaId timestamp')
      .populate('mediaId', 'data url mimeType')
      .sort({ timestamp: 1 })
      .lean(),
    TaskEvent.find({ taskId: t._id }).sort({ at: 1, _id: 1 }).lean(),
  ]);
  return { task: t, messages, events };
}

// ---------- บันทึกประวัติ ----------
function logEvent(taskId: Types.ObjectId, a: Actor, kind: TaskEventKind, from: string, to: string, data: Record<string, unknown>, at: Date) {
  return TaskEvent.create({ taskId, at, actorId: new Types.ObjectId(a.id), actorName: a.name, kind, fromStatus: from, toStatus: to, data });
}

/** Applies $set only if the task still has the version the caller saw (T09), then logs the event. */
async function apply(t: ITask, version: unknown, a: Actor, set: Record<string, unknown>, kind: TaskEventKind, to: string, data: Record<string, unknown>, now: Date) {
  if (Number(version) !== t.version) throw new HttpError(409, CONFLICT);
  // First response (SLA): the owner's first move past "assigned"
  if (!t.firstResponseAt && isOwner(a, t) && kind !== 'edit') set.firstResponseAt = now;
  const r = await Task.updateOne({ _id: t._id, version: t.version }, { $set: set, $inc: { version: 1 } });
  if (!r.modifiedCount) throw new HttpError(409, CONFLICT);
  await logEvent(t._id as Types.ObjectId, a, kind, t.status, to, data, now);
}

// ---------- สร้าง ----------
export interface CreateInput {
  department?: string;
  title?: string;
  description?: string;
  categoryCode?: string;
  priority?: string;
  messageIds?: unknown[];
  /** empty = department queue (rule 3) · self = claim · someone else = assigned by head/admin */
  ownerId?: string;
}

async function checkCategory(code: string, dept: Department) {
  if (!code) return;
  const c = await IssueCategoryMaster.findOne({ code, isActive: true }).select('department').lean();
  if (!c || c.department !== dept) throw new HttpError(400, 'หมวดไม่ตรงกับฝ่าย');
}

/** Task numbers continue after the highest existing one (a lost counter cannot reuse numbers). */
async function nextTaskNo(): Promise<number> {
  if (!(await Counter.exists({ _id: 'task' }))) {
    const top = await Task.findOne().sort({ no: -1 }).select('no').lean();
    await Counter.updateOne({ _id: 'task' }, { $max: { seq: top?.no ?? 0 } }, { upsert: true });
  }
  return nextSeq('task');
}

/** Set only by the server (never from a request body) */
export interface TaskOrigin { source: 'sheet'; sourceRef: string }

export async function createTask(a: Actor, input: CreateInput, now = new Date(), origin?: TaskOrigin) {
  if (a.role === 'viewer') throw new HttpError(403, 'ผู้ดูอย่างเดียวสร้างงานไม่ได้');
  const dept = input.department;
  if (!isActiveDepartment(dept)) throw new HttpError(400, 'เลือกฝ่าย (ฝ่ายนี้ไม่มีหรือปิดใช้งานแล้ว)');
  if (!canWork(a, dept)) throw new HttpError(403, 'สร้างงานได้เฉพาะฝ่ายของตัวเอง');
  const title = text(input.title, 200);
  if (!title) throw new HttpError(400, 'ใส่หัวข้องาน');
  const categoryCode = text(input.categoryCode, 20);
  await checkCategory(categoryCode, dept);
  const priority = (PRIORITIES.includes(input.priority as Priority) ? input.priority : 'NORMAL') as Priority;

  let owner: Actor | null = null;
  const ownerWanted = text(input.ownerId, 30);
  if (ownerWanted) {
    if (ownerWanted !== a.id && !isHeadOf(a, dept)) throw new HttpError(403, 'มอบงานให้คนอื่นได้เฉพาะหัวหน้าฝ่าย');
    owner = ownerWanted === a.id ? a : await actorById(ownerWanted);
    if (!owner || !canWork(owner, dept)) throw new HttpError(400, 'ผู้รับต้องเป็นพนักงานของฝ่ายนี้');
  }

  // Evidence: messages must exist and come from one LINE group (never mix customers)
  const ids = [...new Set((input.messageIds ?? []).map(String))];
  if (ids.length > MAX_EVIDENCE) throw new HttpError(400, `แนบข้อความได้ไม่เกิน ${MAX_EVIDENCE} ข้อความ`);
  let customerGroupId: Types.ObjectId | null = null;
  let firstCustomerAt = now;
  const messageIds = ids.map((m) => oid(m, 'รหัสข้อความ'));
  if (messageIds.length) {
    const rows = await Message.find({ _id: { $in: messageIds } }).select('customerGroupId timestamp').lean();
    if (rows.length !== messageIds.length) throw new HttpError(400, 'ไม่พบข้อความบางรายการ');
    const groups = new Set(rows.map((r) => String(r.customerGroupId)));
    if (groups.size > 1) throw new HttpError(400, 'ข้อความต้องมาจากกลุ่มเดียวกัน');
    customerGroupId = rows[0].customerGroupId as Types.ObjectId;
    firstCustomerAt = new Date(Math.min(...rows.map((r) => new Date(r.timestamp).getTime())));
  }

  const t = await Task.create({
    no: await nextTaskNo(),
    title,
    description: text(input.description, 5000),
    department: dept,
    categoryCode,
    priority,
    status: owner ? 'ASSIGNED' : 'NEW',
    ownerId: owner ? new Types.ObjectId(owner.id) : null,
    assignedAt: owner ? now : null,
    customerGroupId,
    messageIds,
    ...(origin ? { source: origin.source, sourceRef: text(origin.sourceRef, 200) } : {}),
    createdBy: new Types.ObjectId(a.id),
    firstCustomerAt,
  });
  await logEvent(t._id as Types.ObjectId, a, 'create', '', 'NEW', {
    department: dept, messages: messageIds.length, ...(origin ? { source: origin.source, sourceRef: origin.sourceRef } : {}),
  }, now);
  if (owner) {
    if (owner.id === a.id) await logEvent(t._id as Types.ObjectId, a, 'claim', 'NEW', 'ASSIGNED', {}, now);
    else await logEvent(t._id as Types.ObjectId, a, 'assign', 'NEW', 'ASSIGNED', { owner: owner.name, ownerId: owner.id }, now);
  }
  return t;
}

// ---------- แก้ไข ----------
/** Claim (T02): atomic — no version needed */
export async function claimTask(a: Actor, id: string, now = new Date()) {
  const t = await load(id);
  if (!canWork(a, t.department)) throw new HttpError(403, 'รับได้เฉพาะงานของฝ่ายตัวเอง');
  if (t.status !== 'NEW') throw new HttpError(409, 'มีคนรับงานนี้ไปแล้ว');
  const r = await Task.updateOne(
    { _id: t._id, status: 'NEW', ownerId: null },
    { $set: { status: 'ASSIGNED', ownerId: new Types.ObjectId(a.id), assignedAt: t.assignedAt ?? now }, $inc: { version: 1 } }
  );
  if (!r.modifiedCount) throw new HttpError(409, 'มีคนรับงานนี้ไปแล้ว');
  await logEvent(t._id as Types.ObjectId, a, 'claim', 'NEW', 'ASSIGNED', {}, now);
}

/** Head/admin assigns to someone in the department (rule 3: normally people claim) */
export async function assignTask(a: Actor, id: string, userId: unknown, version: unknown, now = new Date()) {
  const t = await load(id);
  if (!isHeadOf(a, t.department)) throw new HttpError(403, 'มอบงานได้เฉพาะหัวหน้าฝ่าย');
  const assignee = await actorById(String(userId ?? ''));
  if (!assignee || !canWork(assignee, t.department)) throw new HttpError(400, 'ผู้รับต้องเป็นพนักงานของฝ่ายนี้');
  if (!ACTIVE_STATUSES.includes(t.status)) throw new HttpError(409, 'งานนี้มอบต่อไม่ได้แล้ว');
  const to = t.status === 'NEW' ? 'ASSIGNED' : t.status;
  await apply(t, version, a, { ownerId: new Types.ObjectId(assignee.id), status: to, assignedAt: t.assignedAt ?? now }, 'assign', to,
    { owner: assignee.name, ownerId: assignee.id, fromOwnerId: t.ownerId ? String(t.ownerId) : '' }, now);
}

export async function transitionTask(a: Actor, id: string, to: unknown, version: unknown, reason: unknown, now = new Date()) {
  const t = await load(id);
  if (!isOwnerOrHead(a, t)) throw new HttpError(403, 'เปลี่ยนสถานะได้เฉพาะผู้รับผิดชอบหรือหัวหน้าฝ่าย');
  if (!TASK_STATUSES.includes(to as TaskStatus) || !canTransition(t.status, to as TaskStatus)) {
    throw new HttpError(400, `เปลี่ยนจาก ${t.status} เป็น ${String(to)} ไม่ได้`);
  }
  const next = to as TaskStatus;
  const why = text(reason, 500);
  if (needsReason(next) && !why) throw new HttpError(400, 'ระบุว่ารออะไร'); // T05
  const set: Record<string, unknown> = { status: next, waitReason: needsReason(next) ? why : '' };
  if (next === 'RESOLVED') set.resolvedAt = now;
  await apply(t, version, a, set, 'transition', next, why ? { reason: why } : {}, now);
}

/** Close (rule 5, T07): people only, needs a resolution note */
export async function closeTask(a: Actor, id: string, note: unknown, version: unknown, now = new Date()) {
  const t = await load(id);
  if (!isOwnerOrHead(a, t)) throw new HttpError(403, 'ปิดงานได้เฉพาะผู้รับผิดชอบหรือหัวหน้าฝ่าย');
  if (t.status !== 'RESOLVED') throw new HttpError(400, 'ต้องกด "แก้แล้ว" ก่อนปิดงาน');
  const n = text(note, 2000);
  if (!n) throw new HttpError(400, 'ใส่ผลการดำเนินการก่อนปิดงาน');
  await apply(t, version, a, { status: 'CLOSED', resolutionNote: n, closedAt: now, closedBy: new Types.ObjectId(a.id) }, 'close', 'CLOSED', { note: n }, now);
}

/** Reopen (CLOSED → IN_PROGRESS); the previous round stays in the events */
export async function reopenTask(a: Actor, id: string, reason: unknown, version: unknown, now = new Date()) {
  const t = await load(id);
  if (!canWork(a, t.department)) throw new HttpError(403, 'เปิดใหม่ได้เฉพาะคนในฝ่าย');
  if (t.status !== 'CLOSED') throw new HttpError(400, 'เปิดใหม่ได้เฉพาะงานที่ปิดแล้ว');
  const why = text(reason, 500);
  if (!why) throw new HttpError(400, 'ระบุเหตุผลที่เปิดใหม่');
  await apply(t, version, a,
    { status: 'IN_PROGRESS', ownerId: t.ownerId ?? new Types.ObjectId(a.id), closedAt: null, closedBy: null, resolvedAt: null },
    'reopen', 'IN_PROGRESS', { reason: why, closedAt: t.closedAt, resolutionNote: t.resolutionNote }, now);
}

/** Transfer (T04): back to the new department's queue; the SLA clock is not reset */
export async function transferTask(a: Actor, id: string, department: unknown, reason: unknown, version: unknown, now = new Date()) {
  const t = await load(id);
  const allowed = isOwnerOrHead(a, t) || (t.status === 'NEW' && canWork(a, t.department));
  if (!allowed) throw new HttpError(403, 'ส่งต่อได้เฉพาะผู้รับผิดชอบ หัวหน้าฝ่าย หรือคนในฝ่ายตอนงานยังไม่มีคนรับ');
  if (!isActiveDepartment(department) || department === t.department) throw new HttpError(400, 'เลือกฝ่ายปลายทาง (ฝ่ายที่เปิดใช้งาน)');
  if (!ACTIVE_STATUSES.includes(t.status)) throw new HttpError(400, 'งานนี้ส่งต่อไม่ได้แล้ว');
  const why = text(reason, 500);
  if (!why) throw new HttpError(400, 'ระบุเหตุผลที่ส่งต่อ');
  await apply(t, version, a, { department, status: 'NEW', ownerId: null, waitReason: '', categoryCode: '' }, 'transfer', 'NEW',
    { from: t.department, to: department, reason: why, fromOwnerId: t.ownerId ? String(t.ownerId) : '' }, now);
}

/** Cancel (T08): head/admin with a reason — not counted in KPI */
export async function cancelTask(a: Actor, id: string, reason: unknown, version: unknown, now = new Date()) {
  const t = await load(id);
  if (!isHeadOf(a, t.department)) throw new HttpError(403, 'ยกเลิกงานได้เฉพาะหัวหน้าฝ่าย');
  if (t.status === 'CLOSED' || t.status === 'CANCELLED') throw new HttpError(400, 'งานนี้จบไปแล้ว');
  const why = text(reason, 500);
  if (!why) throw new HttpError(400, 'ระบุเหตุผลที่ยกเลิก');
  await apply(t, version, a, { status: 'CANCELLED' }, 'cancel', 'CANCELLED', { reason: why }, now);
}

export interface EditInput { title?: unknown; description?: unknown; categoryCode?: unknown; priority?: unknown }
export async function editTask(a: Actor, id: string, input: EditInput, version: unknown, now = new Date()) {
  const t = await load(id);
  if (!canWork(a, t.department)) throw new HttpError(403, 'แก้ได้เฉพาะคนในฝ่าย');
  const set: Record<string, unknown> = {};
  if (input.title !== undefined) {
    const v = text(input.title, 200);
    if (!v) throw new HttpError(400, 'ใส่หัวข้องาน');
    set.title = v;
  }
  if (input.description !== undefined) set.description = text(input.description, 5000);
  if (input.categoryCode !== undefined) {
    const v = text(input.categoryCode, 20);
    await checkCategory(v, t.department);
    set.categoryCode = v;
  }
  if (input.priority !== undefined) {
    if (!PRIORITIES.includes(input.priority as Priority)) throw new HttpError(400, 'ความเร่งด่วนไม่ถูกต้อง');
    set.priority = input.priority;
  }
  if (!Object.keys(set).length) return;
  await apply(t, version, a, set, 'edit', t.status, { fields: Object.keys(set) }, now);
}

/** Internal note — does not change the task version. The owner's first note counts as first response. */
export async function addNote(a: Actor, id: string, note: unknown, now = new Date()) {
  const t = await load(id);
  if (!canRead(a, t) || a.role === 'viewer') throw new HttpError(403, 'ไม่มีสิทธิ์');
  const n = text(note, 2000);
  if (!n) throw new HttpError(400, 'ใส่ข้อความ');
  if (!t.firstResponseAt && isOwner(a, t)) await Task.updateOne({ _id: t._id, firstResponseAt: null }, { $set: { firstResponseAt: now } });
  await logEvent(t._id as Types.ObjectId, a, 'note', t.status, t.status, { note: n }, now);
}

/**
 * More customer messages for an open task (task 040: AI says the chat continues this task).
 * Same group only; does not touch the SLA clock. Bumps the version so open drawers reload.
 */
export async function appendMessages(a: Actor, id: string, messageIds: Types.ObjectId[], note: string, now = new Date()) {
  const t = await load(id);
  if (!canWork(a, t.department)) throw new HttpError(403, 'ไม่มีสิทธิ์');
  if (!OPEN_STATUSES.includes(t.status)) throw new HttpError(400, 'งานนี้ปิดหรือยกเลิกแล้ว');
  if (messageIds.length) {
    const rows = await Message.find({ _id: { $in: messageIds } }).select('customerGroupId').lean();
    if (rows.some((r) => String(r.customerGroupId) !== String(t.customerGroupId))) throw new HttpError(400, 'ข้อความต้องมาจากกลุ่มเดียวกับงาน');
  }
  const have = new Set(t.messageIds.map(String));
  const add = messageIds.filter((m) => !have.has(String(m))).slice(0, Math.max(0, MAX_EVIDENCE - have.size));
  await Task.updateOne({ _id: t._id }, { $push: { messageIds: { $each: add } }, $inc: { version: 1 } });
  await logEvent(t._id as Types.ObjectId, a, 'append', t.status, t.status, { messages: add.length, note: text(note, 500) }, now);
  return t;
}
