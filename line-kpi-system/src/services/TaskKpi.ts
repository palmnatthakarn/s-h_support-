import { Types } from 'mongoose';
import { Task } from '../models/Task';
import { TaskEvent } from '../models/TaskEvent';
import { Department } from '../models/Department';
import { AdminUser } from '../models/AdminUser';
import { ACTIVE_STATUSES, type Department as DeptCode } from '../types/tasks';
import { effectiveAt, getHolidays, holidayRanges } from './Holidays';

/**
 * Task 044 — per-person KPI of the task board for a range of Bangkok days.
 * received: tasks the person claimed or was assigned in the range
 * closed: tasks closed in the range that the person owned (credit goes to the owner, not whoever pressed close)
 * on-time: accept = assignedAt − firstCustomerAt ≤ dept acceptMin; resolve = closedAt − firstCustomerAt ≤ dept resolveMin
 *   (firstCustomerAt on a day off counts from 00:00 of the next working day, never below 0)
 */
export interface PersonKpi {
  userId: string;
  name: string;
  received: number;
  receivedOnTime: number;
  closed: number;
  closedOnTime: number;
  avgResolveMin: number | null;
  openNow: number;
  byDepartment: Partial<Record<DeptCode, number>>;
}
export interface DeptKpi { code: DeptCode; name: string; created: number; closed: number; unassignedNow: number }
export interface TaskKpiReport { from: string; to: string; people: PersonKpi[]; departments: DeptKpi[] }

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const bangkokDay = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });

export async function taskKpi(from: string, to: string, departments: DeptCode[] | null): Promise<TaskKpiReport> {
  if (!DAY.test(from) || !DAY.test(to) || from > to) throw new Error('bad range');
  const start = new Date(`${from}T00:00:00+07:00`);
  const end = new Date(new Date(`${to}T00:00:00+07:00`).getTime() + 86_400_000);
  const inDept = departments ? { department: { $in: departments } } : {};

  const depts = await Department.find(departments ? { code: { $in: departments } } : {}).sort({ order: 1, code: 1 }).lean();
  const sla = new Map(depts.map((d) => [d.code as DeptCode, d]));

  // who took which task in the range
  const takes = await TaskEvent.find({ kind: { $in: ['claim', 'assign'] }, at: { $gte: start, $lt: end } })
    .select('taskId actorId kind data').lean();
  const taskIds = [...new Set(takes.map((e) => String(e.taskId)))].map((id) => new Types.ObjectId(id));
  const [takenTasks, closedTasks, openTasks, created, users] = await Promise.all([
    Task.find({ _id: { $in: taskIds }, ...inDept }).select('department firstCustomerAt assignedAt').lean(),
    Task.find({ status: 'CLOSED', closedAt: { $gte: start, $lt: end }, ...inDept })
      .select('department ownerId closedBy firstCustomerAt closedAt').lean(),
    Task.find({ status: { $in: ACTIVE_STATUSES as string[] }, ...inDept }).select('department ownerId').lean(),
    Task.aggregate<{ _id: DeptCode; n: number }>([
      { $match: { createdAt: { $gte: start, $lt: end }, status: { $ne: 'CANCELLED' }, ...inDept } },
      { $group: { _id: '$department', n: { $sum: 1 } } },
    ]),
    AdminUser.find().select('displayName').lean(),
  ]);
  const userName = new Map(users.map((u) => [String(u._id), u.displayName]));
  const taken = new Map(takenTasks.map((t) => [String(t._id), t]));

  const people = new Map<string, PersonKpi & { resolveSum: number }>();
  const person = (id: string) => {
    let p = people.get(id);
    if (!p) {
      p = { userId: id, name: userName.get(id) ?? '(ลบแล้ว)', received: 0, receivedOnTime: 0, closed: 0, closedOnTime: 0, avgResolveMin: null, openNow: 0, byDepartment: {}, resolveSum: 0 };
      people.set(id, p);
    }
    return p;
  };
  // SLA clock: a chat that came in on a day off starts counting at 00:00 of the next working day (task 046),
  // so handling it on the day off counts as on time (never below 0)
  const ranges = holidayRanges(await getHolidays(), new Date(start.getTime() - 60 * 86_400_000), end);
  const minutes = (a: Date | null | undefined, b: Date | null | undefined) =>
    (a && b ? Math.max(0, (a.getTime() - effectiveAt(b, ranges).getTime()) / 60_000) : null);

  const seen = new Set<string>(); // a person counts a task once, even if re-assigned to them
  for (const e of takes) {
    const t = taken.get(String(e.taskId));
    if (!t) continue;
    const who = e.kind === 'claim' ? String(e.actorId) : String((e.data as { ownerId?: string }).ownerId ?? '');
    if (!who || seen.has(`${who}:${e.taskId}`)) continue;
    seen.add(`${who}:${e.taskId}`);
    const p = person(who);
    p.received++;
    p.byDepartment[t.department] = (p.byDepartment[t.department] ?? 0) + 1;
    const m = minutes(t.assignedAt, t.firstCustomerAt);
    if (m !== null && m <= (sla.get(t.department)?.acceptMin ?? Infinity)) p.receivedOnTime++;
  }
  for (const t of closedTasks) {
    const who = String(t.ownerId ?? t.closedBy ?? '');
    if (!who) continue;
    const p = person(who);
    p.closed++;
    const m = minutes(t.closedAt, t.firstCustomerAt);
    if (m !== null) {
      p.resolveSum += m;
      if (m <= (sla.get(t.department)?.resolveMin ?? Infinity)) p.closedOnTime++;
    }
  }
  for (const t of openTasks) if (t.ownerId) person(String(t.ownerId)).openNow++;

  const createdBy = new Map(created.map((c) => [c._id, c.n]));
  return {
    from, to,
    people: [...people.values()]
      .map(({ resolveSum, ...p }) => ({ ...p, avgResolveMin: p.closed ? Math.round(resolveSum / p.closed) : null }))
      .sort((a, b) => b.received - a.received || b.closed - a.closed || a.name.localeCompare(b.name)),
    departments: depts.map((d) => ({
      code: d.code as DeptCode,
      name: d.name,
      created: createdBy.get(d.code as DeptCode) ?? 0,
      closed: closedTasks.filter((t) => t.department === d.code).length,
      unassignedNow: openTasks.filter((t) => t.department === d.code && !t.ownerId).length,
    })),
  };
}
