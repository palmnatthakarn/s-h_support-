/**
 * Task 040 — AI reads quiet customer chats and suggests (or creates) task-board cards per department,
 * then alerts each department's staff LINE group.
 *
 * One run (every minute while enabled):
 *  1. conversations whose last customer message is ≥ quietMinutes old and has no suggestion yet
 *  2. rules: only stickers / "ขอบคุณ" / "ครับ" → skipped without AI
 *  3. AI (task `taskTriage`) → JSON: is it a task, department, category, title, continues task #N?
 *  4. suggest mode → inbox · auto mode and confidence ≥ threshold → task (or append to the open task)
 *  5. one LINE push per department per run
 */
import { Types } from 'mongoose';
import { AdminUser } from '../models/AdminUser';
import { Conversation, type IConversation } from '../models/Conversation';
import { CustomerGroup } from '../models/CustomerGroup';
import { Department } from '../models/Department';
import { IssueCategoryMaster } from '../models/IssueCategoryMaster';
import { Message, type IMessage } from '../models/Message';
import { Task } from '../models/Task';
import {
  TriageSuggestion, getTriageSettings, type ITriageSettings, type ITriageSuggestion,
} from '../models/TriageSuggestion';
import { OPEN_STATUSES, PRIORITIES, isDepartment, type Department as DeptCode, type Priority } from '../types/tasks';
import { aiRouter } from './ai/AiRouter';
import { pushTextToGroup } from './LinePush';
import { appendMessages, createTask, type Actor } from './TaskService';

const MAX_PER_RUN = 20;
/** A failed AI call is retried on the next runs, up to this many tries */
const MAX_ATTEMPTS = 3;
const CONTEXT_MESSAGES = 20;
const MAX_CHARS = 300;
/** Do not reach back further than this (a fresh install must not triage last month) */
const LOOKBACK_MS = 6 * 60 * 60 * 1000;

const AI_NAME = 'AI คัดแยก';

// ---------- rules ----------

const TRIVIAL = /^(ขอบคุณ(มาก)?|ขอบใจ|thank(s| you)?|thx|ok|okay|โอเค|โอเคร|ครับ|คับ|ค่ะ|คะ|ค่า|จ้า|จ้ะ|ได้(ครับ|ค่ะ|คะ)?|รับทราบ|ทราบแล้ว|เรียบร้อย|สวัสดี|555+|👍|🙏|❤️|😊|ๆ|\s|[!.,~])+$/iu;

/** true when the new customer messages carry nothing to act on */
export function isTrivial(msgs: Pick<IMessage, 'messageType' | 'textContent'>[]): boolean {
  if (!msgs.length) return true;
  return msgs.every((m) => {
    if (m.messageType === 'sticker') return true;
    if (m.messageType !== 'text') return false; // images, files: someone should look
    const t = (m.textContent ?? '').trim();
    return t.length <= 1 || TRIVIAL.test(t);
  });
}

// ---------- AI ----------

export interface AiVerdict {
  isTask: boolean;
  department: DeptCode | null;
  categoryCode: string;
  title: string;
  summary: string;
  priority: Priority;
  appendToNo: number | null;
  confidence: number;
}

interface Category { code: string; name: string; department: string; description?: string }
interface OpenTask { _id: Types.ObjectId; no: number; department: string; title: string }

function line(m: IMessage): string {
  const time = new Date(m.timestamp).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });
  const who = m.senderType === 'customer' ? `ลูกค้า(${m.senderDisplayName})` : `พนักงาน(${m.senderDisplayName})`;
  const body = m.messageType === 'text' ? (m.textContent ?? '').replace(/\s+/g, ' ').slice(0, MAX_CHARS)
    : m.messageType === 'image' ? '[รูปภาพ]' : m.messageType === 'sticker' ? '[สติกเกอร์]' : `[${m.messageType}]`;
  return `[${time}] ${who}: ${body}`;
}

export function buildPrompt(p: {
  groupName: string; departments: { code: string; name: string }[]; categories: Category[];
  openTasks: OpenTask[]; history: IMessage[]; newIds: Set<string>;
}): string {
  const cats = p.categories.map((c) => `${c.code} (${c.department}) ${c.name}${c.description ? ` — ${c.description}` : ''}`).join('\n');
  const open = p.openTasks.length
    ? p.openTasks.map((t) => `#${t.no} [${t.department}] ${t.title}`).join('\n')
    : '(ไม่มี)';
  const chat = p.history.map((m) => `${p.newIds.has(String(m._id)) ? '* ' : '  '}${line(m)}`).join('\n');
  return `คุณคัดแยกแชทลูกค้าในกลุ่ม LINE ให้ฝ่ายที่ต้องทำงาน ตอบเป็น JSON อย่างเดียว

ฝ่าย: ${p.departments.map((d) => `${d.code}=${d.name}`).join(', ')}
หมวด:
${cats}

งานที่ยังเปิดอยู่ของกลุ่มนี้:
${open}

แชทกลุ่ม "${p.groupName}" (บรรทัดที่มี * คือข้อความใหม่ที่ต้องตัดสิน ที่เหลือเป็นบริบท):
${chat}

กติกา:
- is_task=true เมื่อข้อความใหม่ของลูกค้าต้องให้พนักงานทำอะไร (แจ้งปัญหา ขอให้ทำ ถามที่ต้องหาคำตอบ) · ทักทาย ขอบคุณ ตอบรับ หรือพนักงานตอบจบแล้ว = false
- ถ้าเป็นเรื่องเดียวกับงานที่เปิดอยู่ ใส่ append_to เป็นเลขงานนั้น ไม่งั้น null
- category ต้องเป็นรหัสในรายการและอยู่ฝ่ายเดียวกับ department ถ้าไม่ตรงหมวดไหนใส่ ""
- title สั้นไม่เกิน 60 ตัวอักษร summary ไม่เกิน 200 ตัวอักษร (ภาษาไทย)
- priority: URGENT ถ้าใช้งานไม่ได้ทั้งร้าน/เร่งมาก, HIGH ถ้ากระทบงานลูกค้า, ไม่งั้น NORMAL
- confidence 0-1 คือความมั่นใจเรื่องฝ่าย

{"is_task":true,"department":"IT","category":"IT-01","title":"","summary":"","priority":"NORMAL","append_to":null,"confidence":0.8}`;
}

/** The first balanced {...} in the text (models sometimes add a second object or prose after it). */
export function firstJsonObject(raw: string): string | null {
  const start = raw.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i];
    if (inStr) {
      if (ch === '\\') i++;
      else if (ch === '"') inStr = false;
    } else if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return raw.slice(start, i + 1);
  }
  return null;
}

export function parseVerdict(raw: string, categories: Category[], openTasks: OpenTask[]): AiVerdict {
  const obj = firstJsonObject(raw);
  if (!obj) throw new Error(`AI ไม่ได้ตอบเป็น JSON: ${raw.slice(0, 200)}`);
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(obj) as Record<string, unknown>;
  } catch {
    throw new Error(`อ่าน JSON จาก AI ไม่ได้: ${raw.slice(0, 200)}`);
  }
  const department = isDepartment(j.department) ? j.department : null;
  const cat = categories.find((c) => c.code === String(j.category ?? '').trim().toUpperCase());
  const appendNo = Number(j.append_to);
  const conf = Number(j.confidence);
  return {
    isTask: j.is_task === true || j.is_task === 'true',
    department,
    categoryCode: cat && cat.department === department ? cat.code : '',
    title: String(j.title ?? '').trim().slice(0, 120),
    summary: String(j.summary ?? '').trim().slice(0, 500),
    priority: PRIORITIES.includes(j.priority as Priority) ? (j.priority as Priority) : 'NORMAL',
    appendToNo: Number.isInteger(appendNo) && openTasks.some((t) => t.no === appendNo) ? appendNo : null,
    confidence: Number.isFinite(conf) ? Math.min(1, Math.max(0, conf)) : 0,
  };
}

// ---------- run ----------

let running = false;

/** The AI actor: acts as admin, recorded as the superadmin account with the name "AI คัดแยก" */
async function aiActor(): Promise<Actor> {
  const sa = await AdminUser.findOne({ isSuperAdmin: true }).select('_id').lean();
  if (!sa) throw new Error('ไม่พบบัญชี superadmin');
  return { id: String(sa._id), name: AI_NAME, role: 'admin', departments: [] };
}

interface Alert { department: DeptCode; text: string; suggestionId: Types.ObjectId }

export interface RunSummary { checked: number; skipped: number; pending: number; created: number; appended: number; failed: number; alerts: number; note: string }

export async function runTriage(opts: { force?: boolean } = {}, now = new Date()): Promise<RunSummary> {
  const sum: RunSummary = { checked: 0, skipped: 0, pending: 0, created: 0, appended: 0, failed: 0, alerts: 0, note: '' };
  if (running) { sum.note = 'กำลังทำรอบก่อนอยู่'; return sum; }
  running = true;
  try {
    const s = await getTriageSettings();
    if (!s.enabled && !opts.force) { sum.note = 'ปิดอยู่'; return sum; }

    const departments = await Department.find().sort({ code: 1 }).lean();
    const staffGroups = departments.map((d) => d.notifyGroupId).filter(Boolean) as Types.ObjectId[];
    const quietBefore = new Date(now.getTime() - s.quietMinutes * 60_000);
    const since = new Date(now.getTime() - LOOKBACK_MS);

    const convs = await Conversation.find({
      lastCustomerMessageAt: { $gte: since, $lte: quietBefore },
      customerGroupId: { $nin: staffGroups },
    }).sort({ lastCustomerMessageAt: 1 }).limit(200).lean();

    const categories = (await IssueCategoryMaster.find({ isActive: true, code: { $exists: true, $ne: '' } })
      .select('code name department description').sort({ code: 1 }).lean()) as unknown as Category[];
    const alerts: Alert[] = [];
    let actor: Actor | null = null;

    for (const c of convs) {
      if (sum.checked >= MAX_PER_RUN) break;
      const snapshotAt = c.lastCustomerMessageAt!;
      const seen = await TriageSuggestion.findOne({ conversationId: c._id, snapshotAt }).select('status attempts').lean();
      if (seen && (seen.status !== 'failed' || seen.attempts >= MAX_ATTEMPTS)) continue;
      if (seen) await TriageSuggestion.deleteOne({ _id: seen._id, status: 'failed' }); // retry a failed AI call
      sum.checked++;
      actor ??= await aiActor();
      const r = await triageOne(c as unknown as IConversation, snapshotAt, s, departments, categories, actor, (seen?.attempts ?? 0) + 1);
      sum[r.outcome]++;
      if (r.alert) alerts.push(r.alert);
    }

    sum.alerts = await sendAlerts(alerts, departments, s);
    sum.note = `ตรวจ ${sum.checked} · รอคัดแยก ${sum.pending} · สร้างงาน ${sum.created} · ต่อท้าย ${sum.appended} · ไม่ใช่งาน ${sum.skipped} · ผิดพลาด ${sum.failed}`;
    await getTriageSettings().then((x) => x.updateOne({ lastRunAt: now, lastRunNote: sum.note }));
    return sum;
  } finally {
    running = false;
  }
}

type Outcome = 'skipped' | 'pending' | 'created' | 'appended' | 'failed';

async function triageOne(
  c: IConversation, snapshotAt: Date, s: ITriageSettings,
  departments: { code: DeptCode; name: string }[], categories: Category[], actor: Actor, attempts: number,
): Promise<{ outcome: Outcome; alert?: Alert }> {
  // New messages = since the last decided stretch; a still-pending older stretch is re-read and merged
  const prev = await TriageSuggestion.findOne({ conversationId: c._id, snapshotAt: { $lt: snapshotAt }, status: { $ne: 'pending' } })
    .sort({ snapshotAt: -1 }).select('snapshotAt').lean();
  const fresh = await Message.find({
    conversationId: c._id, senderType: 'customer',
    timestamp: { $gt: prev?.snapshotAt ?? new Date(0), $lte: snapshotAt },
  }).sort({ timestamp: 1 }).limit(50).lean();

  const base = { conversationId: c._id, customerGroupId: c.customerGroupId, snapshotAt, messageIds: fresh.map((m) => m._id), attempts };
  const save = async (doc: Partial<ITriageSuggestion>) => {
    try {
      return await TriageSuggestion.create({ ...base, ...doc });
    } catch (e) {
      if ((e as { code?: number }).code === 11000) return null; // another run got it
      throw e;
    }
  };

  if (isTrivial(fresh)) {
    await save({ status: 'skipped', skipReason: 'rule' });
    return { outcome: 'skipped' };
  }

  const [history, group, openTasks] = await Promise.all([
    Message.find({ conversationId: c._id, timestamp: { $lte: snapshotAt } }).sort({ timestamp: -1 }).limit(CONTEXT_MESSAGES).lean(),
    CustomerGroup.findById(c.customerGroupId).select('name').lean(),
    Task.find({ customerGroupId: c.customerGroupId, status: { $in: OPEN_STATUSES } })
      .select('no department title').sort({ no: -1 }).limit(5).lean() as unknown as Promise<OpenTask[]>,
  ]);
  const groupName = group?.name ?? 'ไม่ทราบชื่อกลุ่ม';
  const prompt = buildPrompt({
    groupName, departments, categories, openTasks,
    history: history.reverse() as unknown as IMessage[],
    newIds: new Set(fresh.map((m) => String(m._id))),
  });

  let v: AiVerdict;
  let meta = { provider: '', aiModel: '', promptTokens: 0, completionTokens: 0 };
  try {
    const r = await aiRouter.callWithFailover('taskTriage', (a) => a.complete(prompt, { maxTokens: 600, temperature: 0 }));
    meta = { provider: r.providerName, aiModel: r.modelName, promptTokens: r.result.promptTokens, completionTokens: r.result.completionTokens };
    v = parseVerdict(r.result.content, categories, openTasks);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn('[Triage] AI failed:', msg);
    await save({ status: 'failed', error: msg.slice(0, 500), ...meta });
    return { outcome: 'failed' };
  }

  const verdict = {
    isTask: v.isTask, department: v.department, categoryCode: v.categoryCode, title: v.title || v.summary.slice(0, 60),
    summary: v.summary, priority: v.priority, confidence: v.confidence,
    appendToTaskId: v.appendToNo ? openTasks.find((t) => t.no === v.appendToNo)!._id : null, ...meta,
  };
  if (!v.isTask) {
    await save({ status: 'skipped', skipReason: 'ai', ...verdict });
    return { outcome: 'skipped' };
  }

  const sure = s.mode === 'auto' && v.department && v.confidence >= s.autoConfidence;
  const doc = await save({ status: 'pending', ...verdict });
  if (!doc) return { outcome: 'skipped' };
  await TriageSuggestion.updateMany(
    { conversationId: c._id, status: 'pending', _id: { $ne: doc._id } },
    { $set: { status: 'skipped', skipReason: 'merged' } },
  );
  const who = groupName;

  if (sure) {
    try {
      if (verdict.appendToTaskId) {
        const t = await appendMessages(actor, String(verdict.appendToTaskId), base.messageIds, v.summary);
        await doc.updateOne({ status: 'appended', taskId: t._id, decidedByName: AI_NAME, decidedAt: new Date(), finalDepartment: t.department });
        return { outcome: 'appended', alert: { department: t.department, suggestionId: doc._id as Types.ObjectId, text: `↪ #${t.no} ลูกค้าส่งเพิ่ม: ${v.summary || v.title} — ${who}` } };
      }
      const t = await createTask(actor, {
        department: v.department!, title: verdict.title || 'งานจากแชทลูกค้า', description: v.summary,
        categoryCode: v.categoryCode, priority: v.priority, messageIds: base.messageIds.map(String),
      });
      await doc.updateOne({ status: 'auto', taskId: t._id, decidedByName: AI_NAME, decidedAt: new Date(), finalDepartment: v.department });
      return { outcome: 'created', alert: { department: v.department!, suggestionId: doc._id as Types.ObjectId, text: `🆕 #${t.no} ${t.title} — ${who}${v.priority === 'URGENT' || v.priority === 'HIGH' ? ' ⚠️ด่วน' : ''}` } };
    } catch (e) {
      console.warn('[Triage] auto create failed, left in inbox:', e instanceof Error ? e.message : e);
    }
  }
  const dept = v.department;
  return {
    outcome: 'pending',
    alert: dept ? { department: dept, suggestionId: doc._id as Types.ObjectId, text: `📥 รอยืนยัน: ${verdict.title} — ${who} (มั่นใจ ${Math.round(v.confidence * 100)}%)` } : undefined,
  };
}

/** One push per department with a staff group; marks the suggestions as notified. */
async function sendAlerts(alerts: Alert[], departments: { code: DeptCode; name: string; notifyGroupId?: Types.ObjectId | null }[], s: ITriageSettings): Promise<number> {
  let sent = 0;
  for (const d of departments) {
    const mine = alerts.filter((a) => a.department === d.code);
    if (!mine.length || !d.notifyGroupId) continue;
    const link = s.appBaseUrl ? `\n${s.appBaseUrl.replace(/\/+$/, '')}/tasks` : '';
    const text = `🔔 งานเข้าฝ่าย${d.name} ${mine.length} รายการ\n${mine.map((a) => `• ${a.text}`).join('\n')}${link}`;
    try {
      await pushTextToGroup(d.notifyGroupId, text);
      await TriageSuggestion.updateMany({ _id: { $in: mine.map((a) => a.suggestionId) } }, { $set: { notifiedAt: new Date() } });
      sent++;
    } catch (e) {
      console.warn(`[Triage] LINE push to ${d.code} failed:`, e instanceof Error ? e.message : e);
    }
  }
  return sent;
}

// ---------- scheduler ----------

let timer: NodeJS.Timeout | null = null;
export function startTriageLoop(): void {
  if (timer) return;
  timer = setInterval(() => {
    runTriage().catch((e) => console.error('[Triage] run error:', e));
  }, 60_000);
  console.log('[Triage] loop started (every 60s, does nothing while disabled)');
}
