import { Department } from '../models/Department';
import type { Department as DeptCode } from '../types/tasks';
import { pushTextToGroup } from './LinePush';

/** One line in a department's alert, e.g. "🆕 #12 พิมพ์ไม่ออก — ร้าน A" */
export interface DeptAlert { department: DeptCode; text: string }

/**
 * One LINE push per department that has a staff group (tasks 040, 041).
 * Returns the departments whose push went out; the rest (no group, or push failed) can be retried by the caller.
 */
export async function pushDepartmentAlerts(alerts: DeptAlert[], opts: { appBaseUrl: string; tag?: string }): Promise<Set<DeptCode>> {
  const sent = new Set<DeptCode>();
  if (!alerts.length) return sent;
  const departments = await Department.find().select('code name notifyGroupId').lean();
  const link = opts.appBaseUrl ? `\n${opts.appBaseUrl.replace(/\/+$/, '')}/tasks` : '';
  for (const d of departments) {
    const mine = alerts.filter((a) => a.department === d.code);
    if (!mine.length || !d.notifyGroupId) continue;
    const text = `🔔 งานเข้าฝ่าย${d.name}${opts.tag ? ` ${opts.tag}` : ''} ${mine.length} รายการ\n${mine.map((a) => `• ${a.text}`).join('\n')}${link}`;
    try {
      await pushTextToGroup(d.notifyGroupId, text);
      sent.add(d.code);
    } catch (e) {
      console.warn(`[Alerts] LINE push to ${d.code} failed:`, e instanceof Error ? e.message : e);
    }
  }
  return sent;
}
