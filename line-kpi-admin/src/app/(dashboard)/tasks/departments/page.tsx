'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Building2, Plus } from 'lucide-react';
import { tasksApi } from '@/lib/api';
import { COLOR_LABEL, DEPARTMENT_CODE_RE, DEPARTMENT_COLORS, type DepartmentInfo } from '@/lib/tasks';
import { Btn, COLOR_CLASS, COLOR_DOT, field } from '@/components/tasks/ui';
import { cn } from '@/lib/utils';

/**
 * ฝ่ายและ SLA (task 050): add departments, edit name / SLA / color / AI hint / order, close or reopen.
 * The code never changes after it is created; a department is closed, never deleted, so its history stays.
 */
export default function DepartmentsPage() {
  const [list, setList] = useState<DepartmentInfo[] | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [adding, setAdding] = useState(false);

  const load = () => {
    tasksApi.meta().then((m) => setList(m.departments)).catch((e: Error) => setError(e.message));
  };
  useEffect(load, []);

  const flash = (text: string) => {
    setError('');
    setMsg(text);
    setTimeout(() => setMsg(''), 2500);
  };

  return (
    <div className="p-6 space-y-6 max-w-5xl">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/tasks" className="p-2 rounded-xl hover:bg-surface-container text-on-surface-variant" aria-label="กลับบอร์ดงาน">
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <div className="w-10 h-10 bg-primary/10 rounded-xl flex items-center justify-center">
          <Building2 className="w-5 h-5 text-primary" />
        </div>
        <div className="mr-auto">
          <h1 className="text-2xl font-headline font-extrabold text-on-surface">ฝ่ายและ SLA</h1>
          <p className="text-xs text-on-surface-variant">ฝ่ายในบอร์ดงาน เวลา SLA สี และคำอธิบายที่ AI ใช้คัดแยกงาน</p>
        </div>
        {msg && <span className="text-sm text-emerald-600 font-semibold">{msg}</span>}
        <Btn kind="primary" onClick={() => setAdding(true)} disabled={adding}><Plus className="w-4 h-4" /> เพิ่มฝ่าย</Btn>
      </div>

      {/* fixed: the row that failed may be far down the list */}
      {error && (
        <button type="button" role="alert" onClick={() => setError('')} title="กดเพื่อปิด"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[70] rounded-xl bg-red-600 text-white px-4 py-2.5 text-sm shadow-lg max-w-[90vw]">
          {error}
        </button>
      )}

      {adding && list && (
        <AddDepartment list={list} onCancel={() => setAdding(false)} onError={setError}
          onAdded={(code) => { setAdding(false); flash(`เพิ่มฝ่าย ${code} แล้ว`); load(); }} />
      )}

      <p className="text-xs text-on-surface-variant">
        SLA นับจากข้อความแรกของลูกค้า (นาที) · รับงาน = มีคนกดรับ · ตอบครั้งแรก = ผู้รับผิดชอบเริ่มดำเนินการ · แก้เสร็จ = กด &quot;แก้แล้ว&quot;
        · ปิดใช้งาน = ไม่รับงานใหม่ แต่งานเก่าและ KPI ยังอยู่ครบ (ปิดได้เมื่อไม่มีงานค้าง)
      </p>

      {!list ? <div className="h-48 bg-surface-container rounded-2xl animate-pulse" /> : (
        <div className="space-y-2">
          {list.map((d) => (
            <DeptRow key={d.code} d={d} onError={setError} onSaved={(t) => { flash(t); load(); }} />
          ))}
        </div>
      )}
    </div>
  );
}

function ColorPick({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex items-center gap-1" role="radiogroup" aria-label="สี">
      {DEPARTMENT_COLORS.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={value === c} title={COLOR_LABEL[c]} onClick={() => onChange(c)}
          className={cn('w-6 h-6 rounded-full border-2 transition-transform', COLOR_DOT[c],
            value === c ? 'border-on-surface scale-110' : 'border-transparent')} />
      ))}
    </div>
  );
}

const sla = (v: number, set: (n: number) => void, label: string) => (
  <label className="flex items-center gap-1.5 text-sm">
    <span className="text-on-surface-variant text-xs">{label}</span>
    <input type="number" min={1} className={`${field} w-20`} value={v} onChange={(e) => set(Number(e.target.value))} />
  </label>
);

function DeptRow({ d, onSaved, onError }: { d: DepartmentInfo; onSaved: (msg: string) => void; onError: (e: string) => void }) {
  const init = { name: d.name, acceptMin: d.acceptMin, responseMin: d.responseMin, resolveMin: d.resolveMin, color: d.color, aiHint: d.aiHint, order: d.order };
  const [v, setV] = useState(init);
  const [busy, setBusy] = useState(false);
  const dirty = (Object.keys(init) as (keyof typeof init)[]).some((k) => v[k] !== init[k]);
  const active = d.isActive !== false;

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try { await fn(); onSaved(ok); } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <div className={cn('rounded-2xl px-4 py-3 border bg-surface-container-lowest border-surface-container-high/30 space-y-2', !active && 'opacity-60')}>
      <div className="flex flex-wrap items-center gap-3">
        <span className={cn('px-2 py-0.5 rounded-full text-xs font-bold', COLOR_CLASS[v.color] ?? 'bg-surface-container-high text-on-surface-variant')}>{d.code}</span>
        <input className={`${field} w-40`} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} aria-label="ชื่อฝ่าย" />
        {sla(v.acceptMin, (n) => setV({ ...v, acceptMin: n }), 'รับงาน')}
        {sla(v.responseMin, (n) => setV({ ...v, responseMin: n }), 'ตอบครั้งแรก')}
        {sla(v.resolveMin, (n) => setV({ ...v, resolveMin: n }), 'แก้เสร็จ')}
        {!active && <span className="text-[11px] rounded-full bg-surface-container-high px-2 py-0.5 font-bold text-on-surface-variant">ปิดใช้งาน</span>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <ColorPick value={v.color} onChange={(c) => setV({ ...v, color: c })} />
        <label className="flex items-center gap-1.5 text-sm">
          <span className="text-on-surface-variant text-xs">ลำดับ</span>
          <input type="number" min={0} max={999} className={`${field} w-16`} value={v.order} onChange={(e) => setV({ ...v, order: Number(e.target.value) })} />
        </label>
        <input className={`${field} flex-1 min-w-[16rem]`} maxLength={300} value={v.aiHint} onChange={(e) => setV({ ...v, aiHint: e.target.value })}
          placeholder="ฝ่ายนี้ดูแลเรื่องอะไร (ให้ AI ใช้คัดแยก) เช่น ลาป่วย เงินเดือน สวัสดิการ" aria-label="คำอธิบายให้ AI" />
        <Btn disabled={busy} onClick={() => run(() => tasksApi.saveDepartment(d.code, { isActive: !active }), active ? `ปิดฝ่าย ${d.code} แล้ว` : `เปิดฝ่าย ${d.code} แล้ว`)}>
          {active ? 'ปิดใช้งาน' : 'เปิดใช้งาน'}
        </Btn>
        <Btn kind="primary" disabled={!dirty || busy} onClick={() => run(() => tasksApi.saveDepartment(d.code, v), `บันทึกฝ่าย ${d.code} แล้ว`)}>บันทึก</Btn>
      </div>
    </div>
  );
}

function AddDepartment({ list, onAdded, onCancel, onError }: {
  list: DepartmentInfo[]; onAdded: (code: string) => void; onCancel: () => void; onError: (e: string) => void;
}) {
  const unused = DEPARTMENT_COLORS.find((c) => !list.some((d) => d.color === c)) ?? 'sky';
  const [v, setV] = useState({ code: '', name: '', acceptMin: 5, responseMin: 15, resolveMin: 120, color: unused as string, aiHint: '' });
  const [busy, setBusy] = useState(false);
  const code = v.code.trim().toUpperCase();
  const codeError = !code ? '' : !DEPARTMENT_CODE_RE.test(code)
    ? 'ภาษาอังกฤษตัวใหญ่/ตัวเลข 2–10 ตัว ขึ้นต้นด้วยตัวอักษร'
    : list.some((d) => d.code === code) ? `มีรหัส ${code} แล้ว` : '';

  async function save() {
    setBusy(true);
    try {
      await tasksApi.createDepartment({ ...v, code, name: v.name.trim() });
      onAdded(code);
    } catch (e) {
      onError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl p-4 border border-primary/40 bg-surface-container-lowest space-y-3">
      <p className="font-bold text-on-surface">เพิ่มฝ่ายใหม่</p>
      <div className="flex flex-wrap items-start gap-3">
        <label className="space-y-1">
          <span className="block text-xs text-on-surface-variant">รหัสฝ่าย (แก้ไม่ได้หลังสร้าง)</span>
          <input className={`${field} w-32 uppercase`} maxLength={10} placeholder="เช่น HR" value={v.code} autoFocus
            onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} />
          {codeError && <span className="block text-[11px] text-red-600">{codeError}</span>}
        </label>
        <label className="space-y-1">
          <span className="block text-xs text-on-surface-variant">ชื่อฝ่าย</span>
          <input className={`${field} w-48`} maxLength={50} placeholder="เช่น บุคคล" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
        </label>
        <div className="space-y-1">
          <span className="block text-xs text-on-surface-variant">สี</span>
          <ColorPick value={v.color} onChange={(c) => setV({ ...v, color: c })} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs text-on-surface-variant">SLA (นาที)</span>
        {sla(v.acceptMin, (n) => setV({ ...v, acceptMin: n }), 'รับงาน')}
        {sla(v.responseMin, (n) => setV({ ...v, responseMin: n }), 'ตอบครั้งแรก')}
        {sla(v.resolveMin, (n) => setV({ ...v, resolveMin: n }), 'แก้เสร็จ')}
      </div>
      <input className={`${field} w-full`} maxLength={300} value={v.aiHint} onChange={(e) => setV({ ...v, aiHint: e.target.value })}
        placeholder="ฝ่ายนี้ดูแลเรื่องอะไร (ให้ AI ใช้คัดแยก) เช่น ลาป่วย เงินเดือน สวัสดิการ" />
      <p className="text-xs rounded-xl bg-amber-500/10 text-amber-900 dark:text-amber-200 px-3 py-2">
        เพิ่มแล้วอย่าลืม: ① ใส่คนเข้าฝ่ายที่ <Link href="/tasks/team" className="underline">ตั้งค่าทีม</Link>
        {' '}② เพิ่มหมวดของฝ่ายที่ <Link href="/issue-categories" className="underline">ประเภทปัญหา</Link>
        {' '}③ เลือกกลุ่ม LINE แจ้งเตือนของฝ่ายที่ตั้งค่าทีม → AI คัดแยกงาน
      </p>
      <div className="flex justify-end gap-2">
        <Btn kind="ghost" onClick={onCancel}>ยกเลิก</Btn>
        <Btn kind="primary" disabled={busy || !code || !!codeError || !v.name.trim()} onClick={save}>เพิ่มฝ่าย</Btn>
      </div>
    </div>
  );
}
