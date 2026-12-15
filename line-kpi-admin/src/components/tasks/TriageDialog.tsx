'use client';

import { useCallback, useEffect, useState } from 'react';
import { Inbox, Sparkles, X } from 'lucide-react';
import { tasksApi } from '@/lib/api';
import {
  PRIORITIES, PRIORITY_LABEL, isHeadOf, when, type Department, type Priority, type TaskMeta, type TriageItem,
} from '@/lib/tasks';
import { Bubble } from './TaskDrawer';
import { Btn, DeptPill, field } from './ui';

/**
 * "รอคัดแยก" — what AI read out of customer chats (task 040). A head/admin checks the department,
 * category and title, then makes a task, adds the messages to the open task AI found, or says it is not a task.
 */
export function TriageDialog({ meta, onClose, onChanged, toast }: {
  meta: TaskMeta;
  onClose: () => void;
  onChanged: (openTaskId?: string) => void;
  toast: (text: string, error?: boolean) => void;
}) {
  const [items, setItems] = useState<TriageItem[] | null>(null);
  const load = useCallback(() => {
    tasksApi.triageList().then(setItems).catch((e: Error) => toast(e.message, true));
  }, [toast]);
  useEffect(load, [load]);

  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/40 p-4" onMouseDown={onClose}>
      <div onMouseDown={(e) => e.stopPropagation()} className="w-full max-w-3xl rounded-2xl bg-surface-container-lowest shadow-2xl my-6">
        <header className="flex items-center justify-between px-5 py-4 border-b border-surface-container-high/50">
          <h2 className="font-bold text-on-surface flex items-center gap-2">
            <Inbox className="w-5 h-5 text-primary" /> รอคัดแยก {items ? `(${items.length})` : ''}
          </h2>
          <Btn kind="ghost" onClick={onClose} aria-label="ปิด"><X className="w-4 h-4" /></Btn>
        </header>
        <div className="p-5 space-y-4">
          {!items ? <div className="h-40 rounded-xl bg-surface-container animate-pulse" />
            : !items.length ? <p className="text-center text-sm text-on-surface-variant py-10">ไม่มีรายการรอคัดแยก</p>
              : items.map((it) => (
                <TriageCard key={it._id} it={it} meta={meta} toast={toast}
                  done={(taskId) => { setItems((x) => x?.filter((y) => y._id !== it._id) ?? null); onChanged(taskId); }} />
              ))}
        </div>
      </div>
    </div>
  );
}

function TriageCard({ it, meta, toast, done }: {
  it: TriageItem; meta: TaskMeta; toast: (t: string, e?: boolean) => void; done: (taskId?: string) => void;
}) {
  const me = meta.me;
  const myDepts = meta.departments.filter((d) => d.isActive !== false && isHeadOf(me, d.code));
  const [department, setDepartment] = useState<Department | ''>(it.department && isHeadOf(me, it.department) ? it.department : '');
  const [categoryCode, setCategoryCode] = useState(it.categoryCode);
  const [title, setTitle] = useState(it.title);
  const [priority, setPriority] = useState<Priority>(it.priority);
  const [busy, setBusy] = useState(false);
  const cats = meta.categories.filter((c) => c.department === department);

  async function act(fn: () => Promise<{ id?: string; no?: number } | { ok: boolean }>, msg: (r: { no?: number }) => string) {
    setBusy(true);
    try {
      const r = await fn() as { id?: string; no?: number };
      toast(msg(r));
      done(r.id);
    } catch (e) {
      toast((e as Error).message, true);
      setBusy(false);
    }
  }

  return (
    <article className="rounded-xl border border-surface-container-high/60 p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-on-surface-variant">
        <Sparkles className="w-3.5 h-3.5 text-primary" />
        <span className="font-semibold text-on-surface">{it.customerGroupId?.name ?? 'ไม่ทราบกลุ่ม'}</span>
        <span>· {when(it.createdAt)}</span>
        <span>· AI ว่า {it.department ? <DeptPill d={it.department} /> : 'ไม่แน่ใจฝ่าย'} มั่นใจ {Math.round(it.confidence * 100)}%</span>
      </div>
      {it.summary && <p className="text-sm text-on-surface">{it.summary}</p>}
      <details className="text-sm">
        <summary className="cursor-pointer text-xs text-primary">ข้อความลูกค้า {it.messageIds.length} ข้อความ</summary>
        <div className="space-y-2 mt-2 max-h-72 overflow-y-auto">{it.messageIds.map((m) => <Bubble key={m._id} m={m} />)}</div>
      </details>

      {it.appendToTaskId && (
        <div className="rounded-xl bg-primary/5 px-3 py-2 text-sm flex flex-wrap items-center gap-2">
          <span>AI คิดว่าเป็นเรื่องเดียวกับงาน <b>#{it.appendToTaskId.no}</b> {it.appendToTaskId.title}</span>
          <Btn kind="primary" disabled={busy} className="ml-auto"
            onClick={() => act(() => tasksApi.triageAppend(it._id, it.appendToTaskId!._id), (r) => `แนบข้อความเข้างาน #${r.no} แล้ว`)}>
            ต่อท้ายงาน #{it.appendToTaskId.no}
          </Btn>
        </div>
      )}

      <div className="grid sm:grid-cols-2 gap-2">
        <select className={field} value={department} aria-label="ฝ่าย"
          onChange={(e) => { setDepartment(e.target.value as Department); setCategoryCode(''); }}>
          <option value="">— เลือกฝ่าย —</option>
          {myDepts.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
        </select>
        <select className={field} value={categoryCode} onChange={(e) => setCategoryCode(e.target.value)} aria-label="หมวด" disabled={!department}>
          <option value="">— ไม่ระบุหมวด —</option>
          {cats.map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}
        </select>
        <input className={`${field} sm:col-span-2`} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="หัวข้องาน" maxLength={200} />
        <select className={field} value={priority} onChange={(e) => setPriority(e.target.value as Priority)} aria-label="ความเร่งด่วน">
          {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
        </select>
      </div>
      <div className="flex flex-wrap gap-2 justify-end">
        <Btn kind="danger" disabled={busy}
          onClick={() => act(() => tasksApi.triageReject(it._id), () => 'บันทึกว่าไม่ใช่งานแล้ว')}>ไม่ใช่งาน</Btn>
        <Btn kind="primary" disabled={busy || !department || !title.trim()}
          onClick={() => act(() => tasksApi.triageAccept(it._id, { department, title: title.trim(), categoryCode, priority, description: it.summary }), (r) => `สร้างงาน #${r.no} แล้ว`)}>
          สร้างงาน
        </Btn>
      </div>
    </article>
  );
}
