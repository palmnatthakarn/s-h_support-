'use client';

import { useCallback, useEffect, useState } from 'react';
import { Archive, Inbox, KanbanSquare, Plus, RefreshCw } from 'lucide-react';
import { tasksApi } from '@/lib/api';
import {
  COLUMNS, dur, slaOf, type TaskItem, type TaskMeta, type TaskStatus,
} from '@/lib/tasks';
import { AskProvider } from '@/components/tasks/Ask';
import { NewTaskDialog } from '@/components/tasks/NewTaskDialog';
import { TaskDrawer } from '@/components/tasks/TaskDrawer';
import { TriageDialog } from '@/components/tasks/TriageDialog';
import { Btn, DeptPill, PrioPill, SLA_BORDER, SLA_TEXT, StatusPill, field, registerDepartmentColors } from '@/components/tasks/ui';
import { cn } from '@/lib/utils';

type ColumnKey = (typeof COLUMNS)[number]['key'];
const columnOf = (s: TaskStatus): ColumnKey | null => COLUMNS.find((c) => c.statuses.includes(s))?.key ?? null;
const PRIO_ORDER = ['URGENT', 'HIGH', 'NORMAL', 'LOW'];

export default function TasksPage() {
  return (
    <AskProvider>
      <TaskBoard />
    </AskProvider>
  );
}

function TaskBoard() {
  const [meta, setMeta] = useState<TaskMeta | null>(null);
  const [metaError, setMetaError] = useState('');
  const [tasks, setTasks] = useState<TaskItem[] | null>(null);
  /** board = open work · done = closed + cancelled (with who/when/why) */
  const [view, setView] = useState<'board' | 'done'>('board');
  const [ended, setEnded] = useState('');
  const [department, setDepartment] = useState('');
  const [mine, setMine] = useState(false);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [tick, setTick] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [triageOpen, setTriageOpen] = useState(false);
  const [triageCount, setTriageCount] = useState(0);
  const [over, setOver] = useState<ColumnKey | null>(null);
  const [toastMsg, setToastMsg] = useState<{ text: string; error: boolean } | null>(null);

  const toast = useCallback((text: string, error = false) => {
    setToastMsg({ text, error });
    setTimeout(() => setToastMsg((t) => (t?.text === text ? null : t)), 3500);
  }, []);
  const refresh = () => setTick((x) => x + 1);

  useEffect(() => {
    tasksApi.meta().then((m) => { registerDepartmentColors(m.departments); setMeta(m); }).catch((e: Error) => setMetaError(e.message));
  }, []);

  useEffect(() => {
    let live = true;
    const f = view === 'done' ? { department, mine, q: query, scope: 'done' as const, ended } : { department, mine, q: query };
    tasksApi.list(f)
      .then((t) => { if (live) { setTasks(t); setNow(Date.now()); } })
      .catch((e: Error) => toast(e.message, true));
    return () => { live = false; };
  }, [view, ended, department, mine, query, tick, toast]);

  const switchView = (v: 'board' | 'done') => { if (v !== view) { setTasks(null); setView(v); } };

  // จำนวนรายการที่ AI เสนอรอหัวหน้า/ผู้ดูแลตัดสิน (task 040)
  const decider = meta?.me.role === 'admin' || meta?.me.role === 'head';
  useEffect(() => {
    if (!decider) return;
    tasksApi.triageCount().then((r) => setTriageCount(r.count)).catch(() => {});
  }, [decider, tick]);

  // โหลดใหม่ทุก 20 วินาที (ระยะแรกใช้ polling)
  useEffect(() => {
    const i = setInterval(refresh, 20000);
    return () => clearInterval(i);
  }, []);

  /** Drag across columns = the steps of the state diagram (server checks each one). */
  async function drop(col: ColumnKey, id: string) {
    setOver(null);
    const t = tasks?.find((x) => x._id === id);
    if (!t || columnOf(t.status) === col) return;
    try {
      if (col === 'todo') throw new Error('ย้ายกลับ To Do ไม่ได้ — ใช้ "ส่งต่อฝ่าย" ในรายละเอียดงานแทน');
      if (t.status === 'CLOSED') throw new Error('งานปิดแล้ว — เปิดใหม่ได้จากรายละเอียดงาน');
      let v = t.version;
      let s: TaskStatus = t.status;
      if (s === 'NEW') { await tasksApi.claim(t._id); v++; s = 'ASSIGNED'; }
      const waiting = s === 'WAITING_CUSTOMER' || s === 'WAITING_INTERNAL';
      if (!(col === 'doing' && waiting) && !(col === 'done' && s === 'RESOLVED')) {
        if (s !== 'IN_PROGRESS') { await tasksApi.transition(t._id, 'IN_PROGRESS', v); v++; }
        if (col === 'done') await tasksApi.transition(t._id, 'RESOLVED', v);
      }
    } catch (e) {
      toast((e as Error).message, true);
    }
    refresh();
  }

  if (metaError) {
    return (
      <div className="p-6">
        <p className="rounded-xl bg-red-500/10 text-red-600 px-4 py-3 text-sm">เปิดบอร์ดงานไม่ได้: {metaError}</p>
      </div>
    );
  }

  const myDepartments = meta ? meta.departments.filter((d) => meta.me.departments.includes(d.code)) : [];
  const sorted = (list: TaskItem[]) => [...list].sort((a, b) =>
    PRIO_ORDER.indexOf(a.priority) - PRIO_ORDER.indexOf(b.priority) ||
    new Date(a.firstCustomerAt).getTime() - new Date(b.firstCustomerAt).getTime());

  return (
    <div className="p-6 space-y-5 h-full flex flex-col">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-3 mr-auto">
          <div className="w-10 h-10 bg-primary/10 rounded-xl flex items-center justify-center">
            <KanbanSquare className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-headline font-extrabold text-on-surface">{view === 'done' ? 'งานที่จบแล้ว' : 'บอร์ดงาน'}</h1>
            <p className="text-xs text-on-surface-variant">
              {meta ? `${meta.me.name} · ${meta.me.role === 'admin' ? 'ผู้ดูแล' : meta.me.departments.join(', ') || 'ยังไม่อยู่ฝ่ายไหน'}` : 'กำลังโหลด…'}
            </p>
          </div>
        </div>
        <div className="flex rounded-xl bg-surface-container p-0.5" role="tablist" aria-label="มุมมอง">
          {([['board', 'บอร์ด', KanbanSquare], ['done', 'งานที่จบแล้ว', Archive]] as const).map(([v, label, Icon]) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => switchView(v)}
              className={cn('flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-sm font-semibold transition-colors',
                view === v ? 'bg-surface-container-lowest text-on-surface shadow-sm' : 'text-on-surface-variant hover:text-on-surface')}>
              <Icon className="w-4 h-4" /> {label}
            </button>
          ))}
        </div>
        {view === 'done' && (
          <select className={field} value={ended} onChange={(e) => setEnded(e.target.value)} aria-label="จบแบบไหน">
            <option value="">ยกเลิกและปิดแล้ว</option>
            <option value="CANCELLED">เฉพาะที่ยกเลิก</option>
            <option value="CLOSED">เฉพาะที่ปิดแล้ว</option>
          </select>
        )}
        {/* ฝ่ายที่เห็น: ผู้ดูแลเลือกได้ทุกฝ่าย · คนอื่นเห็นเฉพาะฝ่ายที่ถูกกำหนดในตั้งค่าทีม (server กรองซ้ำ) */}
        {meta && (meta.me.role === 'admin' ? (
          <select className={field} value={department} onChange={(e) => setDepartment(e.target.value)} aria-label="ฝ่าย">
            <option value="">ทุกฝ่าย</option>
            {meta.departments.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
          </select>
        ) : myDepartments.length > 1 ? (
          <select className={field} value={department} onChange={(e) => setDepartment(e.target.value)} aria-label="ฝ่าย">
            <option value="">ทุกฝ่ายของฉัน</option>
            {myDepartments.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
          </select>
        ) : myDepartments.length === 1 ? (
          <span className="px-3 py-1.5 rounded-xl text-sm font-semibold bg-surface-container text-on-surface">
            ฝ่าย {myDepartments[0].name}
          </span>
        ) : null)}
        <label className="flex items-center gap-1.5 text-sm text-on-surface whitespace-nowrap">
          <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> งานของฉัน
        </label>
        <form onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); }}>
          <input className={`${field} w-44`} placeholder="ค้นหา หรือ #เลขงาน" value={q} onChange={(e) => setQ(e.target.value)} />
        </form>
        <Btn kind="ghost" onClick={refresh} aria-label="โหลดใหม่"><RefreshCw className="w-4 h-4" /></Btn>
        {decider && (
          <Btn kind={triageCount ? 'primary' : 'default'} onClick={() => setTriageOpen(true)}>
            <Inbox className="w-4 h-4" /> รอคัดแยก{triageCount ? ` (${triageCount})` : ''}
          </Btn>
        )}
        {meta && meta.me.role !== 'viewer' && (
          <Btn kind="primary" onClick={() => setCreating(true)}><Plus className="w-4 h-4" /> งานใหม่</Btn>
        )}
      </div>

      {view === 'done' ? (
        !tasks || !meta ? (
          <div className="h-64 bg-surface-container rounded-2xl animate-pulse" />
        ) : (
          <DoneList tasks={tasks} onOpen={setOpenId} />
        )
      ) : !tasks || !meta ? (
        <div className="grid md:grid-cols-3 gap-4">
          {COLUMNS.map((c) => <div key={c.key} className="h-64 bg-surface-container rounded-2xl animate-pulse" />)}
        </div>
      ) : (
        <div className="grid md:grid-cols-3 gap-4 flex-1 min-h-0">
          {COLUMNS.map((col) => {
            const list = sorted(tasks.filter((t) => columnOf(t.status) === col.key));
            return (
              <section
                key={col.key}
                onDragOver={(e) => { e.preventDefault(); setOver(col.key); }}
                onDragLeave={() => setOver((o) => (o === col.key ? null : o))}
                onDrop={(e) => drop(col.key, e.dataTransfer.getData('text/plain'))}
                className={cn('rounded-2xl bg-surface-container-low p-3 flex flex-col min-h-[16rem] transition-colors',
                  over === col.key && 'ring-2 ring-primary/50 bg-primary/5')}
              >
                <header className="flex items-center gap-2 px-1 pb-2">
                  <h2 className="font-bold text-on-surface">{col.label}</h2>
                  <span className="text-xs rounded-full bg-surface-container-high px-2 py-0.5 text-on-surface-variant">{list.length}</span>
                </header>
                <div className="space-y-2 overflow-y-auto">
                  {list.map((t) => {
                    const sla = slaOf(t, meta.departments, now);
                    return (
                      <article
                        key={t._id}
                        draggable
                        tabIndex={0}
                        onDragStart={(e) => e.dataTransfer.setData('text/plain', t._id)}
                        onClick={() => setOpenId(t._id)}
                        onKeyDown={(e) => { if (e.key === 'Enter') setOpenId(t._id); }}
                        className={cn('rounded-xl bg-surface-container-lowest p-3 border border-surface-container-high/40 border-l-4 cursor-pointer hover:shadow-md transition-shadow space-y-1.5',
                          SLA_BORDER[sla.level])}
                      >
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-bold text-on-surface-variant">#{t.no}</span>
                          <DeptPill d={t.department} />
                          {t.categoryCode && <span className="text-[10px] text-on-surface-variant">{t.categoryCode}</span>}
                          {t.priority !== 'NORMAL' && <PrioPill p={t.priority} />}
                        </div>
                        <h3 className="text-sm font-semibold text-on-surface break-words">{t.title}</h3>
                        {t.customerGroupId?.name && <p className="text-xs text-on-surface-variant truncate">{t.customerGroupId.name}</p>}
                        {t.source === 'sheet' && <p className="text-xs text-emerald-700 truncate">📄 ชีต {t.sourceRef}</p>}
                        <div className="flex items-center justify-between gap-2">
                          <StatusPill s={t.status} />
                          <span className="text-xs text-on-surface-variant truncate">{t.ownerId?.displayName ?? 'ยังไม่มีคนรับ'}</span>
                        </div>
                        {sla.level !== 'none' ? (
                          <p className={cn('text-[11px]', SLA_TEXT[sla.level])}>
                            รอมา {dur(now - new Date(t.firstCustomerAt).getTime())} · {sla.label}
                          </p>
                        ) : t.status === 'RESOLVED' ? <p className="text-[11px] text-on-surface-variant">แก้แล้ว รอกดปิดงาน</p> : null}
                      </article>
                    );
                  })}
                  {!list.length && <p className="text-center text-xs text-on-surface-variant py-8">ไม่มีงาน</p>}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {openId && meta && (
        <TaskDrawer id={openId} meta={meta} onClose={() => setOpenId(null)} onChanged={refresh} toast={toast} />
      )}
      {creating && meta && (
        <NewTaskDialog meta={meta} onClose={() => setCreating(false)} toast={toast}
          onCreated={(id) => { setCreating(false); refresh(); setOpenId(id); }} />
      )}
      {triageOpen && meta && (
        <TriageDialog meta={meta} toast={toast} onClose={() => { setTriageOpen(false); refresh(); }}
          onChanged={() => refresh()} />
      )}
      {toastMsg && (
        <div className={cn('fixed bottom-5 left-1/2 -translate-x-1/2 z-[70] rounded-xl px-4 py-2.5 text-sm shadow-lg max-w-[90vw]',
          toastMsg.error ? 'bg-red-600 text-white' : 'bg-on-surface text-surface')}>
          {toastMsg.text}
        </div>
      )}
    </div>
  );
}

const fmt = (iso: string) => new Date(iso).toLocaleString('th-TH', {
  timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit',
});

/** Closed and cancelled work, newest first: who ended it, when, and the reason (cancel) or result (close). */
function DoneList({ tasks, onOpen }: { tasks: TaskItem[]; onOpen: (id: string) => void }) {
  if (!tasks.length) {
    return <p className="rounded-2xl bg-surface-container-low text-center text-sm text-on-surface-variant py-16">ไม่มีงานที่จบแล้ว</p>;
  }
  return (
    <div className="rounded-2xl bg-surface-container-low p-2 overflow-y-auto flex-1 min-h-0">
      <ul className="space-y-1.5">
        {tasks.map((t) => {
          const e = t.ended;
          const cancelled = t.status === 'CANCELLED';
          return (
            <li key={t._id}>
              <button type="button" onClick={() => onOpen(t._id)}
                className="w-full text-left rounded-xl bg-surface-container-lowest p-3 border border-surface-container-high/40 hover:shadow-md transition-shadow">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-bold text-on-surface-variant">#{t.no}</span>
                  <DeptPill d={t.department} />
                  <StatusPill s={t.status} />
                  <span className="text-sm font-semibold text-on-surface break-words min-w-0">{t.title}</span>
                  {t.customerGroupId?.name && <span className="text-xs text-on-surface-variant truncate">· {t.customerGroupId.name}</span>}
                </div>
                <p className="mt-1 text-xs text-on-surface-variant">
                  {cancelled ? 'ยกเลิกโดย' : 'ปิดโดย'} <b className="text-on-surface">{e?.by ?? '—'}</b>
                  {e?.at && <> · {fmt(e.at)}</>}
                  {!cancelled && t.ownerId?.displayName && <> · ผู้รับผิดชอบ {t.ownerId.displayName}</>}
                </p>
                {e?.text && (
                  <p className={cn('mt-1 text-sm rounded-lg px-2.5 py-1.5 break-words whitespace-pre-wrap',
                    cancelled ? 'bg-amber-500/10 text-amber-900 dark:text-amber-200' : 'bg-surface-container text-on-surface')}>
                    <span className="font-semibold">{cancelled ? 'เหตุผล: ' : 'ผล: '}</span>{e.text}
                  </p>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {tasks.length >= 300 && <p className="text-center text-xs text-on-surface-variant py-2">แสดง 300 งานล่าสุด · ใช้ช่องค้นหาเพื่อหางานที่เก่ากว่า</p>}
    </div>
  );
}
