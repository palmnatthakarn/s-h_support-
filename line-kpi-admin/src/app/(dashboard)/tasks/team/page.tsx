'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Users } from 'lucide-react';
import { tasksApi } from '@/lib/api';
import { DEPARTMENTS, ROLE_LABEL, TASK_ROLES, type DepartmentInfo, type TeamData, type TeamUser } from '@/lib/tasks';
import { Btn, field } from '@/components/tasks/ui';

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
