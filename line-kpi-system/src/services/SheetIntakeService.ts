/**
 * Task 041 — a Google Sheet row becomes a task on the board, and the department's staff LINE group is told.
 *
 * Department: the mapped department column if it names one → AI (task `taskTriage`) → the source's default.
 * A row is stored once per (source, rowKey); sending it again returns the same task number.
 */
import crypto from 'crypto';
import { Types } from 'mongoose';
import { Department } from '../models/Department';
import { IssueCategoryMaster } from '../models/IssueCategoryMaster';
import { SheetIntake, SheetSource, type DeptFrom, type ISheetSource } from '../models/SheetSource';
import { getTriageSettings } from '../models/TriageSuggestion';
import { PRIORITIES, isActiveDepartment, type Department as DeptCode, type Priority } from '../types/tasks';
import { aiRouter } from './ai/AiRouter';
import { pushDepartmentAlerts } from './DepartmentAlerts';
import { HttpError, createTask } from './TaskService';
import { aiActor, parseItems } from './TriageService';

export const MAX_COLUMNS = 50;
export const MAX_VALUE = 1000;
/** AI must be at least this sure, else the source's default department is used */
const AI_MIN_CONFIDENCE = 0.5;

// ---------- secret ----------

export const hashToken = (t: string) => crypto.createHash('sha256').update(t, 'utf8').digest('hex');

export function newToken(): { token: string; hash: string; hint: string } {
  const token = `shs_${crypto.randomBytes(24).toString('base64url')}`;
  return { token, hash: hashToken(token), hint: token.slice(-4) };
}

/** Constant-time check of "Bearer <secret>" against the stored hash */
export function tokenMatches(header: string | undefined, hash: string): boolean {
  const m = /^Bearer\s+(\S+)$/i.exec(header ?? '');
  if (!m || !hash) return false;
  const a = Buffer.from(hashToken(m[1]), 'hex');
  const b = Buffer.from(hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---------- reading a row ----------

/** Row from the script → clean { header: value } (string values, size-capped, empty dropped) */
export function cleanRow(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new HttpError(400, 'row ต้องเป็น object { หัวคอลัมน์: ค่า }');
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, MAX_COLUMNS)) {
    const key = String(k).trim().slice(0, 100);
    const val = v === null || v === undefined ? '' : String(v).trim().slice(0, MAX_VALUE);
    if (key && val && key !== '__proto__') out[key] = val;
  }
  if (!Object.keys(out).length) throw new HttpError(400, 'แถวว่าง');
  return out;
}

const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase();

/** Value of a mapped column (header match ignores spaces and case) */
export function pick(row: Record<string, string>, header: string): string {
  if (!header) return '';
  const want = norm(header);
  const k = Object.keys(row).find((x) => norm(x) === want);
  return k ? row[k] : '';
}

/** "IT", "it", "ฝ่ายบัญชี", "บัญชี" … → department code, by code or department name */
export function matchDepartment(v: string, departments: { code: string; name: string }[]): DeptCode | null {
  const x = norm(v).replace(/^ฝ่าย/, '');
  if (!x) return null;
  for (const d of departments) {
    const name = norm(d.name).replace(/^ฝ่าย/, '');
    if (x === d.code.toLowerCase() || (name && (x === name || x.includes(name)))) return isActiveDepartment(d.code) ? d.code : null;
  }
  return null;
}

const PRIORITY_WORDS: [RegExp, Priority][] = [
  [/^(urgent|ด่วนมาก|ด่วนที่สุด|วิกฤต)/i, 'URGENT'],
  [/^(high|ด่วน|สูง|เร่ง)/i, 'HIGH'],
  [/^(low|ต่ำ|ไม่ด่วน|ไม่เร่ง)/i, 'LOW'],
  [/^(normal|ปกติ|กลาง)/i, 'NORMAL'],
];
export function matchPriority(v: string): Priority | null {
  const x = v.trim();
  if (!x) return null;
  if (PRIORITIES.includes(x.toUpperCase() as Priority)) return x.toUpperCase() as Priority;
  return PRIORITY_WORDS.find(([rx]) => rx.test(x))?.[1] ?? null;
}

/** Every column, one per line, for the task description and the AI prompt */
export const rowText = (row: Record<string, string>) => Object.entries(row).map(([k, v]) => `${k}: ${v}`).join('\n');

interface Category { code: string; name: string; department: string; description?: string }

export function buildSheetPrompt(p: { sourceName: string; departments: { code: string; name: string }[]; categories: Category[]; row: Record<string, string> }): string {
  const cats = p.categories.map((c) => `${c.code} (${c.department}) ${c.name}${c.description ? ` — ${c.description}` : ''}`).join('\n');
  return `คุณคัดแยกงานที่มีคนกรอกลงชีต "${p.sourceName}" ให้ฝ่ายที่ต้องทำ ตอบเป็น JSON อย่างเดียว

ฝ่าย: ${p.departments.map((d) => `${d.code}=${d.name}`).join(', ')}
หมวด:
${cats}

แถวที่กรอก:
${rowText(p.row)}

กติกา:
- ตอบ 1 item เสมอ เลือกฝ่ายที่ควรทำเรื่องนี้มากที่สุด
- category ต้องเป็นรหัสในรายการและอยู่ฝ่ายเดียวกับ department ถ้าไม่ตรงหมวดไหนใส่ ""
- title สั้นไม่เกิน 60 ตัวอักษร summary ไม่เกิน 200 ตัวอักษร (ภาษาไทย)
- priority ปกติใส่ NORMAL · HIGH เมื่อบอกว่ารีบ/มีกำหนดส่ง/งานหยุดอยู่ · URGENT เฉพาะเมื่อทั้งร้านหรือหลายเครื่องใช้งานไม่ได้ · LOW สำหรับคำถามทั่วไปไม่เร่ง
- confidence 0-1 คือความมั่นใจเรื่องฝ่าย

{"items":[{"department":"IT","category":"IT-01","title":"","summary":"","priority":"NORMAL","append_to":null,"confidence":0.8,"messages":[]}]}`;
}

// ---------- intake ----------

export interface IntakeResult { no: number; department: DeptCode; duplicate: boolean }

export async function receiveRow(source: ISheetSource, body: { rowKey?: unknown; rowNumber?: unknown; row?: unknown }): Promise<IntakeResult> {
  const rowKey = String(body.rowKey ?? '').trim().slice(0, 200);
  if (!rowKey) throw new HttpError(400, 'ต้องมี rowKey');
  // Only the tab this source is linked to (the script puts the tab's gid in front of the key)
  if (source.sheetGid !== null && source.sheetGid !== undefined && !rowKey.startsWith(`${source.sheetGid}:`)) {
    throw new HttpError(400, 'แถวนี้ไม่ได้มาจากแท็บที่เชื่อมไว้');
  }
  const row = cleanRow(body.row);
  const rn = Number(body.rowNumber);
  const rowNumber = Number.isInteger(rn) && rn > 0 ? rn : null;

  // Headers seen so far (a row only carries its non-empty cells), for the column pickers
  await SheetSource.updateOne({ _id: source._id }, { $set: { lastReceivedAt: new Date() }, $addToSet: { lastHeaders: { $each: Object.keys(row) } } });

  // Claim the row; a second send of the same row gets the first one's task
  const existing = await SheetIntake.findOne({ sourceId: source._id, rowKey });
  if (existing?.status === 'created') return { no: existing.taskNo!, department: existing.department!, duplicate: true };
  if (existing?.status === 'processing' && Date.now() - existing.updatedAt.getTime() < 120_000) {
    throw new HttpError(409, 'แถวนี้กำลังสร้างงานอยู่ ลองใหม่อีกครั้ง');
  }
  let intake = existing;
  if (intake) {
    const r = await SheetIntake.updateOne({ _id: intake._id, status: intake.status, updatedAt: intake.updatedAt }, { $set: { status: 'processing', rowNumber, error: '' } });
    if (!r.modifiedCount) throw new HttpError(409, 'แถวนี้กำลังสร้างงานอยู่ ลองใหม่อีกครั้ง');
  } else {
    try {
      intake = await SheetIntake.create({ sourceId: source._id, rowKey, rowNumber, status: 'processing' });
    } catch (e) {
      if ((e as { code?: number }).code === 11000) throw new HttpError(409, 'แถวนี้กำลังสร้างงานอยู่ ลองใหม่อีกครั้ง');
      throw e;
    }
  }

  try {
    const departments = await Department.find().select('code name').sort({ code: 1 }).lean();
    const c = source.columns;
    const locked = source.lockDepartment !== false;
    let department = locked ? source.defaultDepartment : matchDepartment(pick(row, c.department), departments);
    let from: DeptFrom = locked ? 'tab' : 'column';
    let title = pick(row, c.title);
    let summary = '';
    let categoryCode = '';
    let priority = matchPriority(pick(row, c.priority));
    const ai = { aiModel: '', promptTokens: 0, completionTokens: 0 };

    // AI picks the department when the sheet does not say, and writes a title when there is no title column
    if (source.useAi && (!department || !title)) {
      try {
        const categories = (await IssueCategoryMaster.find({ isActive: true, code: { $exists: true, $ne: '' } })
          .select('code name department description').sort({ code: 1 }).lean()) as unknown as Category[];
        // a locked tab: AI only picks a title and a category inside that tab's department
        const prompt = buildSheetPrompt({
          sourceName: source.name,
          departments: locked ? departments.filter((d) => d.code === department) : departments,
          categories: locked ? categories.filter((k) => k.department === department) : categories,
          row,
        });
        const r = await aiRouter.callWithFailover('taskTriage', (a) => a.complete(prompt, { maxTokens: 500, temperature: 0 }));
        Object.assign(ai, { aiModel: r.modelName, promptTokens: r.result.promptTokens, completionTokens: r.result.completionTokens });
        const it = parseItems(r.result.content, categories, [], 0)[0];
        if (it) {
          if (!department && it.department && it.confidence >= AI_MIN_CONFIDENCE) { department = it.department; from = 'ai'; }
          if (it.department === department) categoryCode = it.categoryCode;
          title ||= it.title;
          summary = it.summary;
          priority ??= it.priority;
        }
      } catch (e) {
        console.warn(`[Sheets] AI failed for "${source.name}", using defaults:`, e instanceof Error ? e.message : e);
      }
    }
    if (!department) { department = source.defaultDepartment; from = 'default'; }

    const detail = pick(row, c.detail);
    const requester = pick(row, c.requester);
    const alertFields = (source.alertColumns ?? []).slice(0, 10)
      .map((h) => ({ k: h, v: pick(row, h).replace(/\s+/g, ' ').slice(0, 200) })).filter((f) => f.v);
    title = (title || detail || summary || `งานจากชีต ${source.name}`).replace(/\s+/g, ' ').slice(0, 120);
    const description = [summary && `สรุป: ${summary}`, rowText(row)].filter(Boolean).join('\n\n');
    const where = `${source.name}${rowNumber ? ` แถว ${rowNumber}` : ''}`;

    const actor = await aiActor(`Google Sheets: ${source.name}`);
    const t = await createTask(actor, {
      department, title, description, categoryCode, priority: priority ?? 'NORMAL',
    }, new Date(), { source: 'sheet', sourceRef: where });

    await SheetIntake.updateOne({ _id: intake!._id }, {
      $set: { status: 'created', taskId: t._id, taskNo: t.no, department, departmentFrom: from, title: t.title, requester: requester.slice(0, 100), alertFields, error: '', ...ai },
    });
    void flushSheetAlerts(); // tell the department now; the loop retries if this push fails
    return { no: t.no, department, duplicate: false };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await SheetIntake.updateOne({ _id: intake!._id }, { $set: { status: 'failed', error: msg.slice(0, 500) } });
    throw e;
  }
}

// ---------- alerts ----------

let flushing = false;

/** Rows made into tasks in the last hour and not yet announced → one push per department */
export async function flushSheetAlerts(): Promise<void> {
  if (flushing) return;
  flushing = true;
  try {
    const rows = await SheetIntake.find({ status: 'created', notifiedAt: null, createdAt: { $gte: new Date(Date.now() - 3600_000) } })
      .sort({ createdAt: 1 }).limit(50).populate('sourceId', 'name columns').populate('taskId', 'no title priority description').lean();
    if (!rows.length) return;
    const alerts = rows.flatMap((r) => {
      const t = r.taskId as unknown as { no: number; title: string; priority: Priority } | null;
      const src = r.sourceId as unknown as { name: string } | null;
      if (!t || !r.department) return [];
      const urgent = t.priority === 'URGENT' || t.priority === 'HIGH' ? ' ⚠️ด่วน' : '';
      // "ชีต <name> แถว N" — no task number, no brackets (asked 2026-12-09)
      const name = src?.name ?? '';
      const where = `${name.startsWith('ชีต') ? '' : 'ชีต '}${name}${r.rowNumber ? ` แถว ${r.rowNumber}` : ''}`;
      const text = r.alertFields?.length
        ? `🆕 ${where}${urgent}\n${r.alertFields.map((f) => `   ${f.k}: ${f.v}`).join('\n')}`
        : `🆕 ${where}${urgent}\n   ${t.title}${r.requester ? ` — ${r.requester}` : ''}`;
      return [{ department: r.department, id: r._id as Types.ObjectId, text }];
    });
    const s = await getTriageSettings();
    const sent = await pushDepartmentAlerts(alerts, { appBaseUrl: s.appBaseUrl, tag: '(จากชีต)' });
    const done = await Department.find({ $or: [{ code: { $in: [...sent] } }, { notifyGroupId: null }] }).select('code').lean();
    const doneCodes = new Set(done.map((d) => d.code));
    // Departments without a group are marked too (nothing to send); failed pushes stay for the next round
    const ids = alerts.filter((a) => doneCodes.has(a.department)).map((a) => a.id);
    if (ids.length) await SheetIntake.updateMany({ _id: { $in: ids } }, { $set: { notifiedAt: new Date() } });
  } catch (e) {
    console.warn('[Sheets] alert flush failed:', e instanceof Error ? e.message : e);
  } finally {
    flushing = false;
  }
}

let timer: NodeJS.Timeout | null = null;
export function startSheetAlertLoop(): void {
  if (timer) return;
  timer = setInterval(() => { void flushSheetAlerts(); }, 60_000);
}
