import { Router, Request, Response } from 'express';
import { HolidaySettings } from '../../models/HolidaySettings';
import { getHolidays, clearHolidayCache, isHoliday } from '../../services/Holidays';

/** Task 046 — days off. Read: any login (Monitor shows "today is a holiday"). Change: superadmin or `settings`. */
export const holidayRoutes = Router();

const DAY = /^\d{4}-\d{2}-\d{2}$/;

async function view() {
  const h = await getHolidays();
  const today = isHoliday(h, new Date());
  return { ...h, todayIsHoliday: today.holiday, todayName: today.name };
}

// GET /api/v1/holidays
holidayRoutes.get('/', async (_req: Request, res: Response) => {
  res.json(await view());
});

// PUT /api/v1/holidays { weekdays: number[], dates: [{date, name}] }
holidayRoutes.put('/', async (req: Request, res: Response) => {
  const me = req.adminUser;
  if (!me || !(me.isSuperAdmin || me.permissions.includes('settings'))) {
    res.status(403).json({ error: 'ตั้งวันหยุดได้เฉพาะผู้มีสิทธิ์ตั้งค่าระบบ' });
    return;
  }
  const b = req.body as { weekdays?: unknown; dates?: unknown };
  const weekdays = Array.isArray(b.weekdays)
    ? [...new Set(b.weekdays.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort()
    : null;
  const dates = Array.isArray(b.dates)
    ? b.dates
        .map((d) => ({ date: String((d as { date?: unknown })?.date ?? '').trim(), name: String((d as { name?: unknown })?.name ?? '').trim().slice(0, 60) }))
        .filter((d) => DAY.test(d.date) && !Number.isNaN(Date.parse(d.date)))
    : null;
  if (!weekdays || !dates || dates.length > 200) {
    res.status(400).json({ error: 'ข้อมูลวันหยุดไม่ถูกต้อง' });
    return;
  }
  const unique = [...new Map(dates.map((d) => [d.date, d])).values()].sort((x, y) => x.date.localeCompare(y.date));
  await HolidaySettings.updateOne({ key: 'default' }, { $set: { weekdays, dates: unique } }, { upsert: true });
  clearHolidayCache();
  res.json(await view());
});
