import { Router, Request, Response, NextFunction } from 'express';
import { Types } from 'mongoose';
import { SheetSource } from '../models/SheetSource';
import { receiveRow, tokenMatches } from '../services/SheetIntakeService';
import { HttpError } from '../services/TaskService';

/**
 * POST /webhook/sheets/:sourceId  (task 041)
 * Called by the Apps Script inside a Google Sheet: Authorization: Bearer <secret>,
 * body { rowKey, rowNumber, row: { header: value } } → { no } (the task number, also for a row sent before).
 * Public through the Funnel like the LINE webhook, so every call needs the source's secret.
 */
const sheetRouter = Router();

/** Per-source limit: a broken script must not flood the board or the AI */
const LIMIT = 60;
const WINDOW_MS = 60_000;
const hits = new Map<string, { n: number; since: number }>();
function tooMany(key: string): boolean {
  const now = Date.now();
  const h = hits.get(key);
  if (!h || now - h.since > WINDOW_MS) { hits.set(key, { n: 1, since: now }); return false; }
  return ++h.n > LIMIT;
}

sheetRouter.post('/:sourceId', async (req: Request, res: Response) => {
  const id = req.params.sourceId;
  if (!Types.ObjectId.isValid(id)) { res.status(404).json({ error: 'ไม่พบแหล่งชีต' }); return; }
  if (tooMany(id)) { res.status(429).json({ error: 'ส่งถี่เกินไป รอสักครู่' }); return; }
  const source = await SheetSource.findById(id);
  // Same answer for unknown source and wrong secret: nothing to learn by guessing ids
  if (!source || !tokenMatches(req.get('authorization'), source.tokenHash)) {
    res.status(401).json({ error: 'รหัสลับไม่ถูกต้อง' });
    return;
  }
  if (!source.enabled) { res.status(403).json({ error: 'แหล่งชีตนี้ถูกปิดอยู่' }); return; }
  const r = await receiveRow(source, req.body ?? {});
  res.status(r.duplicate ? 200 : 201).json(r);
});

sheetRouter.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  next(err);
});

export { sheetRouter };
