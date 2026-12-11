import { Router, Request, Response } from 'express';
import { taskKpi, bangkokDay } from '../../services/TaskKpi';

/** รายงาน → KPI งานรายคน. Mounted behind the `kpi` permission, which shows every department. */
export const kpiRoutes = Router();

// GET /api/v1/reports/kpi?from=YYYY-MM-DD&to=YYYY-MM-DD
kpiRoutes.get('/', async (req: Request, res: Response) => {
  const today = bangkokDay();
  const from = typeof req.query.from === 'string' && req.query.from ? req.query.from : today;
  const to = typeof req.query.to === 'string' && req.query.to ? req.query.to : from;
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || !(days >= 0 && days <= 366)) {
    res.status(400).json({ error: 'ช่วงวันที่ไม่ถูกต้อง (ไม่เกิน 1 ปี)' });
    return;
  }
  res.json(await taskKpi(from, to, null));
});
