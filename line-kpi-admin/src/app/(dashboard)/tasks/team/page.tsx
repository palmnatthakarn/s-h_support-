'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Sparkles, Users } from 'lucide-react';
import { tasksApi } from '@/lib/api';
import {
  DEPARTMENTS, ROLE_LABEL, TASK_ROLES, when, type DepartmentInfo, type TeamData, type TeamUser, type TriageSettings, type TriageStats,
} from '@/lib/tasks';
import { Btn, field } from '@/components/tasks/ui';
import { SheetPanel } from '@/components/tasks/SheetPanel';

/** Task board team settings: each user's role and departments, link to LINE employee, and department SLA. */
export default function TaskTeamPage() {
  const [team, setTeam] = useState<TeamData | null>(null);
  const [departments, setDepartments] = useState<DepartmentInfo[]>([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = () => {
    Promise.all([tasksApi.team(), tasksApi.meta()])
      .then(([t, m]) => { setTeam(t); setDepartments(m.departments); })
      .catch((e: Error) => setError(e.message));
  };
  useEffect(load, []);

  const flash = (text: string) => {
    setMsg(text);
    setTimeout(() => setMsg(''), 2500);
  };

  return (
    <div className="p-6 space-y-6 max-w-5xl">
      <div className="flex items-center gap-3">
        <Link href="/tasks" className="p-2 rounded-xl hover:bg-surface-container text-on-surface-variant" aria-label="กลับบอร์ดงาน">
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <div className="w-10 h-10 bg-primary/10 rounded-xl flex items-center justify-center">
          <Users className="w-5 h-5 text-primary" />
        </div>
        <div>
          <h1 className="text-2xl font-headline font-extrabold text-on-surface">ตั้งค่าทีม</h1>
          <p className="text-xs text-on-surface-variant">ฝ่ายและบทบาทในบอร์ดงานของผู้ใช้แต่ละคน และเวลา SLA ของแต่ละฝ่าย</p>
        </div>
        {msg && <span className="ml-auto text-sm text-emerald-600 font-semibold">{msg}</span>}
      </div>

      {error && <p className="rounded-xl bg-red-500/10 text-red-600 px-4 py-3 text-sm">{error}</p>}

      <section className="space-y-2">
        <h2 className="font-bold text-on-surface">ผู้ใช้งาน</h2>
        <p className="text-xs text-on-surface-variant">
          เพิ่มผู้ใช้ใหม่ที่หน้า &quot;ผู้ใช้งาน&quot; และให้สิทธิ์ &quot;บอร์ดงาน&quot; ก่อน · ผูกกับพนักงาน LINE เพื่อให้ KPI การตอบแชตกับงานนับเป็นคนเดียวกัน
        </p>
        {!team ? <div className="h-40 bg-surface-container rounded-2xl animate-pulse" /> : (
          <div className="space-y-2">
            {team.users.map((u) => <UserRow key={u.id} u={u} team={team} onSaved={() => { flash('บันทึกแล้ว'); load(); }} onError={setError} />)}
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-bold text-on-surface">เวลา SLA (นาที)</h2>
        <p className="text-xs text-on-surface-variant">นับจากข้อความแรกของลูกค้า · รับงาน = มีคนกดรับ · ตอบครั้งแรก = ผู้รับผิดชอบเริ่มดำเนินการ · แก้เสร็จ = กด &quot;แก้แล้ว&quot;</p>
        <div className="space-y-2">
          {departments.map((d) => <DeptRow key={d.code} d={d} onSaved={() => { flash('บันทึก SLA แล้ว'); load(); }} onError={setError} />)}
        </div>
      </section>

      <TriagePanel departments={departments} flash={flash} onError={setError} onDeptSaved={load} />

      <SheetPanel departments={departments} flash={flash} onError={setError} />
    </div>
  );
}

function UserRow({ u, team, onSaved, onError }: { u: TeamUser; team: TeamData; onSaved: () => void; onError: (e: string) => void }) {
  const [role, setRole] = useState(u.role);
  const [depts, setDepts] = useState<string[]>(u.departments);
  const [employeeId, setEmployeeId] = useState(u.employeeId);
  const [busy, setBusy] = useState(false);
  const dirty = role !== u.role || employeeId !== u.employeeId || depts.slice().sort().join() !== u.departments.slice().sort().join();

  async function save() {
    setBusy(true);
    try {
      await tasksApi.saveTeamUser(u.id, { role, departments: depts, employeeId });
      onSaved();
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 border bg-surface-container-lowest border-surface-container-high/30 ${u.isActive ? '' : 'opacity-50'}`}>
      <div className="w-44 min-w-0">
        <p className="text-sm font-semibold text-on-surface truncate">{u.name}</p>
        <p className="text-[11px] text-on-surface-variant truncate">@{u.username}{u.isSuperAdmin ? ' · Super Admin' : ''}{u.isActive ? '' : ' · ปิดใช้งาน'}</p>
      </div>
      {u.isSuperAdmin ? (
        <span className="text-xs text-on-surface-variant">ผู้ดูแลทุกฝ่ายเสมอ</span>
      ) : (
        <>
          <select className={field} value={role} onChange={(e) => setRole(e.target.value as TeamUser['role'])} aria-label="บทบาท">
            {TASK_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
          <div className="flex gap-3">
            {DEPARTMENTS.map((d) => (
              <label key={d} className="flex items-center gap-1 text-sm">
                <input type="checkbox" checked={depts.includes(d)}
                  onChange={(e) => setDepts((cur) => (e.target.checked ? [...cur, d] : cur.filter((x) => x !== d)))} />
                {d}
              </label>
            ))}
          </div>
        </>
      )}
      <select className={`${field} max-w-[14rem]`} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} aria-label="พนักงาน LINE">
        <option value="">— ไม่ผูกพนักงาน LINE —</option>
        {team.employees.map((e) => <option key={e.id} value={e.id}>{e.name} ({e.employeeCode})</option>)}
      </select>
      <Btn kind="primary" className="ml-auto" disabled={!dirty || busy} onClick={save}>บันทึก</Btn>
    </div>
  );
}

function DeptRow({ d, onSaved, onError }: { d: DepartmentInfo; onSaved: () => void; onError: (e: string) => void }) {
  const [v, setV] = useState({ name: d.name, acceptMin: d.acceptMin, responseMin: d.responseMin, resolveMin: d.resolveMin });
  const [busy, setBusy] = useState(false);
  const dirty = v.name !== d.name || v.acceptMin !== d.acceptMin || v.responseMin !== d.responseMin || v.resolveMin !== d.resolveMin;
  const num = (k: 'acceptMin' | 'responseMin' | 'resolveMin', label: string) => (
    <label className="flex items-center gap-1.5 text-sm">
      <span className="text-on-surface-variant text-xs">{label}</span>
      <input type="number" min={1} className={`${field} w-24`} value={v[k]} onChange={(e) => setV({ ...v, [k]: Number(e.target.value) })} />
    </label>
  );

  async function save() {
    setBusy(true);
    try {
      await tasksApi.saveDepartment(d.code, v);
      onSaved();
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 border bg-surface-container-lowest border-surface-container-high/30">
      <span className="w-12 font-bold text-on-surface">{d.code}</span>
      <input className={`${field} w-32`} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} aria-label="ชื่อฝ่าย" />
      {num('acceptMin', 'รับงาน')}
      {num('responseMin', 'ตอบครั้งแรก')}
      {num('resolveMin', 'แก้เสร็จ')}
      <Btn kind="primary" className="ml-auto" disabled={!dirty || busy} onClick={save}>บันทึก</Btn>
    </div>
  );
}

// ---------- AI คัดแยกงาน + แจ้งเตือน LINE (task 040) ----------

function TriagePanel({ departments, flash, onError, onDeptSaved }: {
  departments: DepartmentInfo[]; flash: (t: string) => void; onError: (e: string) => void; onDeptSaved: () => void;
}) {
  const [s, setS] = useState<TriageSettings | null>(null);
  const [v, setV] = useState({ enabled: false, mode: 'suggest' as TriageSettings['mode'], quietMinutes: 2, confidencePct: 70, appBaseUrl: '' });
  const [stats, setStats] = useState<TriageStats | null>(null);
  const [busy, setBusy] = useState(false);
  const [runNote, setRunNote] = useState('');

  const load = () => {
    tasksApi.triageSettings().then((x) => {
      setS(x);
      setV({ enabled: x.enabled, mode: x.mode, quietMinutes: x.quietMinutes, confidencePct: Math.round(x.autoConfidence * 100), appBaseUrl: x.appBaseUrl });
    }).catch((e: Error) => onError(e.message));
    tasksApi.triageStats(30).then(setStats).catch(() => {});
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, []);

  async function wrap(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try { await fn(); flash(ok); load(); } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  }

  const dirty = !!s && (v.enabled !== s.enabled || v.mode !== s.mode || v.quietMinutes !== s.quietMinutes
    || v.confidencePct !== Math.round(s.autoConfidence * 100) || v.appBaseUrl !== s.appBaseUrl);
  const decided = stats ? stats.decided.agreed + stats.decided.edited + stats.decided.rejected : 0;

  return (
    <section className="space-y-3">
      <h2 className="font-bold text-on-surface flex items-center gap-2"><Sparkles className="w-4 h-4 text-primary" /> AI คัดแยกงานจากแชทลูกค้า</h2>
      <p className="text-xs text-on-surface-variant">
        AI อ่านแชทลูกค้าเมื่อเงียบไปตามเวลาที่ตั้ง แล้วเสนองานให้ฝ่ายที่ถูก · ใช้ AI ตามงาน &quot;คัดแยกงานเข้าฝ่าย&quot; ในหน้าตั้งค่า → Task Routing
      </p>
      {!s ? <div className="h-32 bg-surface-container rounded-2xl animate-pulse" /> : (
        <div className="rounded-2xl px-4 py-4 border bg-surface-container-lowest border-surface-container-high/30 space-y-3">
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={v.enabled} onChange={(e) => setV({ ...v, enabled: e.target.checked })} /> เปิดใช้งาน
            </label>
            <label className="flex items-center gap-1.5 text-sm">
              <span className="text-xs text-on-surface-variant">โหมด</span>
              <select className={field} value={v.mode} onChange={(e) => setV({ ...v, mode: e.target.value as TriageSettings['mode'] })}>
                <option value="suggest">เสนอ — หัวหน้ากดยืนยันทุกงาน</option>
                <option value="auto">อัตโนมัติ — มั่นใจพอสร้างงานเลย</option>
              </select>
            </label>
            <label className="flex items-center gap-1.5 text-sm">
              <span className="text-xs text-on-surface-variant">รอลูกค้าเงียบ (นาที)</span>
              <input type="number" min={1} max={60} className={`${field} w-20`} value={v.quietMinutes} onChange={(e) => setV({ ...v, quietMinutes: Number(e.target.value) })} />
            </label>
            {v.mode === 'auto' && (
              <label className="flex items-center gap-1.5 text-sm">
                <span className="text-xs text-on-surface-variant">สร้างเองเมื่อมั่นใจ ≥ (%)</span>
                <input type="number" min={50} max={100} className={`${field} w-20`} value={v.confidencePct} onChange={(e) => setV({ ...v, confidencePct: Number(e.target.value) })} />
              </label>
            )}
          </div>
          <label className="flex flex-wrap items-center gap-1.5 text-sm">
            <span className="text-xs text-on-surface-variant">ลิงก์หน้าเว็บในข้อความแจ้งเตือน</span>
            <input className={`${field} flex-1 min-w-[16rem]`} placeholder="https://… (ว่าง = ไม่ใส่ลิงก์)" value={v.appBaseUrl} onChange={(e) => setV({ ...v, appBaseUrl: e.target.value })} />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-on-surface-variant mr-auto">
              รอบล่าสุด: {s.lastRunAt ? `${when(s.lastRunAt)} · ${s.lastRunNote}` : 'ยังไม่เคยรัน'}{runNote ? ` — ${runNote}` : ''}
            </span>
            <Btn disabled={busy} onClick={() => wrap(async () => { const r = await tasksApi.triageRun(); setRunNote(r.note); }, 'รันแล้ว')}>รันตอนนี้</Btn>
            <Btn kind="primary" disabled={!dirty || busy} onClick={() => wrap(() => tasksApi.saveTriageSettings({
              enabled: v.enabled, mode: v.mode, quietMinutes: v.quietMinutes, autoConfidence: v.confidencePct / 100, appBaseUrl: v.appBaseUrl,
            }), 'บันทึกการตั้งค่า AI แล้ว')}>บันทึก</Btn>
          </div>
        </div>
      )}

      <h3 className="font-semibold text-on-surface text-sm pt-2">กลุ่ม LINE แจ้งเตือนของแต่ละฝ่าย</h3>
      <p className="text-xs text-on-surface-variant">
        เชิญบอทตัวเดิมเข้ากลุ่มพนักงาน แล้วพิมพ์อะไรก็ได้ในกลุ่ม 1 ข้อความ กลุ่มจะขึ้นในรายการ · กลุ่มที่เลือกจะไม่ถูกเอาไปคัดแยกเป็นแชทลูกค้า · ข้อความแจ้งใช้โควตาข้อความรายเดือนของ OA
      </p>
      <div className="space-y-2">
        {departments.map((d) => (
          <NotifyRow key={d.code} d={d} groups={s?.groups ?? []} busy={busy}
            save={(g) => wrap(async () => { await tasksApi.saveDepartment(d.code, { notifyGroupId: g }); onDeptSaved(); }, 'บันทึกกลุ่มแล้ว')}
            test={() => wrap(() => tasksApi.testNotify(d.code), `ส่งข้อความทดสอบเข้ากลุ่มฝ่าย${d.name}แล้ว`)} />
        ))}
      </div>

      {stats && (
        <div className="rounded-2xl px-4 py-3 border bg-surface-container-lowest border-surface-container-high/30 text-sm space-y-1">
          <p className="font-semibold text-on-surface">ความแม่นของ AI ({stats.days} วันล่าสุด)</p>
          <p className="text-on-surface-variant">
            คนตัดสินแล้ว {decided} รายการ: ตรงตามที่ AI เสนอ {stats.decided.agreed}
            {decided ? ` (${Math.round((stats.decided.agreed / decided) * 100)}%)` : ''} · ต้องแก้ฝ่าย/หมวด {stats.decided.edited} · ไม่ใช่งาน {stats.decided.rejected}
          </p>
          <p className="text-on-surface-variant">
            AI สร้างเอง {stats.byStatus.auto ?? 0} · ต่อท้ายงานเดิม {stats.byStatus.appended ?? 0} · รอคัดแยก {stats.byStatus.pending ?? 0}
            · กฎกรองทิ้ง {stats.byStatus['skipped:rule'] ?? 0} · AI ว่าไม่ใช่งาน {stats.byStatus['skipped:ai'] ?? 0} · ผิดพลาด {stats.byStatus.failed ?? 0}
          </p>
          <p className="text-on-surface-variant">
            เรียก AI {stats.tokens.calls} ครั้ง · โทเค็นขาเข้า {stats.tokens.prompt.toLocaleString()} · ขาออก {stats.tokens.completion.toLocaleString()}
          </p>
        </div>
      )}
    </section>
  );
}

function NotifyRow({ d, groups, busy, save, test }: {
  d: DepartmentInfo; groups: { id: string; name: string }[]; busy: boolean; save: (groupId: string) => void; test: () => void;
}) {
  const [g, setG] = useState(d.notifyGroupId);
  useEffect(() => setG(d.notifyGroupId), [d.notifyGroupId]);
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 border bg-surface-container-lowest border-surface-container-high/30">
      <span className="w-24 font-bold text-on-surface">{d.name}</span>
      <select className={`${field} flex-1 min-w-[14rem]`} value={g} onChange={(e) => setG(e.target.value)} aria-label={`กลุ่ม LINE ฝ่าย${d.name}`}>
        <option value="">— ไม่แจ้งเตือน —</option>
        {groups.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
      <Btn disabled={busy || !d.notifyGroupId || g !== d.notifyGroupId} onClick={test}>ส่งทดสอบ</Btn>
      <Btn kind="primary" disabled={busy || g === d.notifyGroupId} onClick={() => save(g)}>บันทึก</Btn>
    </div>
  );
}
