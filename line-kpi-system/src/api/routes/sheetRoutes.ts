import { Router, Request, Response } from 'express';
import { Types } from 'mongoose';
import { SheetIntake, SheetSource } from '../../models/SheetSource';
import { getTriageSettings } from '../../models/TriageSuggestion';
import { newToken } from '../../services/SheetIntakeService';
import { HttpError } from '../../services/TaskService';
import { isActiveDepartment } from '../../types/tasks';

/**
 * Google Sheet sources (task 041) — /api/v1/tasks/sheets, mounted inside taskRoutes. Team managers only.
 * The secret is returned once, by POST / and POST /:id/token; only its hash is stored.
 */
const router = Router();

/** ตั้งค่าทีม (บทบาท/ฝ่าย/SLA/ชีต/AI คัดแยก): superadmin or the `team-settings` permission */
const canManageTeam = (req: Request) => !!req.adminUser && (req.adminUser.isSuperAdmin || req.adminUser.permissions.includes('team-settings'));
router.use((req, _res, next) => {
  if (!canManageTeam(req)) throw new HttpError(403, 'ตั้งค่าได้เฉพาะผู้มีสิทธิ์ตั้งค่าทีม');
  next();
});

const COLUMN_KEYS = ['title', 'detail', 'requester', 'department', 'priority'] as const;

function view(s: unknown) {
  const x = s as unknown as {
    _id: unknown; name: string; enabled: boolean; tokenHint: string; columns: Record<string, string>;
    useAi: boolean; lockDepartment?: boolean; defaultDepartment: string; sheetUrl: string; sheetGid: number | null; alertColumns: string[]; dateHeader: string; dateColumn: string; dateFillRequires: string[]; lastHeaders: string[]; lastReceivedAt: Date | null; createdAt: Date;
  };
  return {
    id: String(x._id), name: x.name, enabled: x.enabled, tokenHint: x.tokenHint,
    columns: Object.fromEntries(COLUMN_KEYS.map((k) => [k, x.columns?.[k] ?? ''])),
    useAi: x.useAi, lockDepartment: x.lockDepartment !== false, defaultDepartment: x.defaultDepartment, sheetUrl: x.sheetUrl ?? '', sheetGid: x.sheetGid ?? null, alertColumns: x.alertColumns ?? [], dateHeader: x.dateHeader ?? 'DATE', dateColumn: x.dateColumn ?? '', dateFillRequires: x.dateFillRequires ?? [], lastHeaders: x.lastHeaders ?? [],
    lastReceivedAt: x.lastReceivedAt, createdAt: x.createdAt,
  };
}

/** Body → fields to set (shared by create and update) */
function fields(b: Record<string, unknown>): Record<string, unknown> {
  const set: Record<string, unknown> = {};
  if (b.name !== undefined) {
    const n = String(b.name).trim().slice(0, 60);
    if (!n) throw new HttpError(400, 'ใส่ชื่อแหล่ง');
    set.name = n;
  }
  if (b.enabled !== undefined) set.enabled = b.enabled === true;
  if (b.useAi !== undefined) set.useAi = b.useAi === true;
  if (b.lockDepartment !== undefined) set.lockDepartment = b.lockDepartment === true;
  if (b.defaultDepartment !== undefined) {
    if (!isActiveDepartment(b.defaultDepartment)) throw new HttpError(400, 'ฝ่ายตั้งต้นไม่ถูกต้อง');
    set.defaultDepartment = b.defaultDepartment;
  }
  if (b.sheetUrl !== undefined) {
    const u = String(b.sheetUrl).trim().slice(0, 300);
    if (!u) { set.sheetUrl = ''; set.sheetGid = null; } else {
      if (!/^https:\/\/docs\.google\.com\/spreadsheets\/d\/[\w-]+/.test(u)) throw new HttpError(400, 'ลิงก์ต้องเป็นลิงก์ Google Sheets (https://docs.google.com/spreadsheets/d/…)');
      const gid = /[#&?]gid=(\d+)/.exec(u);
      if (!gid) throw new HttpError(400, 'ลิงก์ต้องมี gid=… ของแท็บ (เปิดแท็บนั้นแล้วคัดลอกลิงก์จากแถบที่อยู่)');
      set.sheetUrl = u;
      set.sheetGid = Number(gid[1]);
    }
  }
  if (b.alertColumns !== undefined) {
    if (!Array.isArray(b.alertColumns)) throw new HttpError(400, 'คอลัมน์ในข้อความแจ้งเตือนไม่ถูกต้อง');
    set.alertColumns = [...new Set(b.alertColumns.map((x) => String(x).trim().slice(0, 100)).filter(Boolean))].slice(0, 10);
  }
  if (b.dateHeader !== undefined) set.dateHeader = String(b.dateHeader).trim().slice(0, 100) || 'DATE';
  if (b.dateColumn !== undefined) {
    const c = String(b.dateColumn).trim().toUpperCase();
    if (c && !/^[A-Z]{1,2}$/.test(c)) throw new HttpError(400, 'คอลัมน์วันที่ต้องเป็นตัวอักษร เช่น A');
    set.dateColumn = c;
  }
  if (b.dateFillRequires !== undefined) {
    if (!Array.isArray(b.dateFillRequires)) throw new HttpError(400, 'คอลัมน์ที่ต้องครบไม่ถูกต้อง');
    set.dateFillRequires = [...new Set(b.dateFillRequires.map((x) => String(x).trim().slice(0, 100)).filter(Boolean))].slice(0, 20);
  }
  if (b.columns !== undefined) {
    if (!b.columns || typeof b.columns !== 'object') throw new HttpError(400, 'การจับคู่คอลัมน์ไม่ถูกต้อง');
    const c = b.columns as Record<string, unknown>;
    for (const k of COLUMN_KEYS) if (c[k] !== undefined) set[`columns.${k}`] = String(c[k]).trim().slice(0, 100);
  }
  return set;
}

// GET /sheets — sources, the public webhook base, and recent rows
router.get('/', async (_req: Request, res: Response) => {
  const [sources, s, recent] = await Promise.all([
    SheetSource.find().sort({ createdAt: 1 }).lean(),
    getTriageSettings(),
    SheetIntake.find().sort({ createdAt: -1 }).limit(30)
      .select('sourceId rowNumber status taskId taskNo department departmentFrom title requester error notifiedAt createdAt').lean(),
  ]);
  res.json({
    webhookBaseUrl: s.webhookBaseUrl ?? '',
    sources: sources.map(view),
    recent: recent.map((r) => ({ ...r, id: String(r._id), sourceId: String(r.sourceId), taskId: r.taskId ? String(r.taskId) : '' })),
  });
});

// PUT /sheets/settings { webhookBaseUrl } — the public address the script calls (the Funnel URL)
router.put('/settings', async (req: Request, res: Response) => {
  const u = String(req.body?.webhookBaseUrl ?? '').trim().replace(/\/+$/, '');
  if (u && !/^https:\/\/[^\s/]+(\/[^\s]*)?$/i.test(u)) throw new HttpError(400, 'URL ต้องขึ้นต้นด้วย https://');
  const s = await getTriageSettings();
  await s.updateOne({ $set: { webhookBaseUrl: u } });
  res.json({ ok: true });
});

// POST /sheets { name, ... } → source + secret (shown once)
router.post('/', async (req: Request, res: Response) => {
  const set = fields(req.body ?? {});
  if (!set.name) throw new HttpError(400, 'ใส่ชื่อแหล่ง');
  const t = newToken();
  const doc: Record<string, unknown> = { tokenHash: t.hash, tokenHint: t.hint };
  for (const [k, v] of Object.entries(set)) {
    if (k.startsWith('columns.')) (doc.columns ??= {} as Record<string, unknown>), ((doc.columns as Record<string, unknown>)[k.slice(8)] = v);
    else doc[k] = v;
  }
  const s = await SheetSource.create(doc);
  res.status(201).json({ source: view(s.toObject()), token: t.token });
});

function oid(id: string) {
  if (!Types.ObjectId.isValid(id)) throw new HttpError(400, 'รหัสแหล่งไม่ถูกต้อง');
  return id;
}

router.put('/:id', async (req: Request, res: Response) => {
  const r = await SheetSource.updateOne({ _id: oid(req.params.id) }, { $set: fields(req.body ?? {}) });
  if (!r.matchedCount) throw new HttpError(404, 'ไม่พบแหล่งชีต');
  res.json({ ok: true });
});

// POST /sheets/:id/token — new secret; the old one stops working at once
router.post('/:id/token', async (req: Request, res: Response) => {
  const t = newToken();
  const r = await SheetSource.updateOne({ _id: oid(req.params.id) }, { $set: { tokenHash: t.hash, tokenHint: t.hint } });
  if (!r.matchedCount) throw new HttpError(404, 'ไม่พบแหล่งชีต');
  res.json({ token: t.token });
});

// DELETE /sheets/:id — tasks already made stay; the row log of this source goes
router.delete('/:id', async (req: Request, res: Response) => {
  const id = oid(req.params.id);
  const r = await SheetSource.deleteOne({ _id: id });
  if (!r.deletedCount) throw new HttpError(404, 'ไม่พบแหล่งชีต');
  await SheetIntake.deleteMany({ sourceId: id });
  res.json({ ok: true });
});

export { router as sheetRoutes };
