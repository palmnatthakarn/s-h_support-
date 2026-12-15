'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { tasksApi } from '@/lib/api';
import {
  ACTIVE_STATUSES, PRIORITIES, PRIORITY_LABEL, STATUS_LABEL, canWork, categoryName, deptName, dur, isHeadOf, isOwnerOrHead,
  slaOf, when, type TaskDetail, type TaskEventItem, type TaskMessage, type TaskMeta, type TaskStatus,
} from '@/lib/tasks';
import { useAsk } from './Ask';
import { Btn, DeptPill, SLA_TEXT, StatusPill, field } from './ui';

const KIND: Record<string, string> = {
  create: 'สร้างงาน', claim: 'รับงาน', assign: 'มอบงาน', transition: 'เปลี่ยนสถานะ', close: 'ปิดงาน',
  reopen: 'เปิดใหม่', transfer: 'ส่งต่อฝ่าย', cancel: 'ยกเลิกงาน', edit: 'แก้ไข', note: 'โน้ต', append: 'แนบข้อความลูกค้าเพิ่ม',
};

/** Side panel with one task: facts, actions for its status, LINE messages, history and notes. */
export function TaskDrawer({ id, meta, onClose, onChanged, toast }: {
  id: string;
  meta: TaskMeta;
  onClose: () => void;
  onChanged: () => void;
  toast: (msg: string, error?: boolean) => void;
}) {
  const ask = useAsk();
  const [d, setD] = useState<TaskDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let live = true;
    tasksApi.get(id).then((x) => live && setD(x)).catch((e: Error) => toast(e.message, true));
    return () => { live = false; };
  }, [id, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await fn();
      toast(done);
      onChanged();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
      setReload((x) => x + 1);
    }
  }

  const shell = (body: React.ReactNode) => (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onMouseDown={onClose}>
      <aside className="w-full max-w-xl h-full bg-surface-container-lowest shadow-2xl overflow-y-auto" onMouseDown={(e) => e.stopPropagation()}>
        {body}
      </aside>
    </div>
  );
  if (!d) return shell(<div className="p-6 text-sm text-on-surface-variant">กำลังโหลด…</div>);

  const t = d.task;
  const me = meta.me;
  const inDept = canWork(me, t.department);
  const head = isHeadOf(me, t.department);
  const ownerOrHead = isOwnerOrHead(me, t);
  const open = ACTIVE_STATUSES.includes(t.status) || t.status === 'RESOLVED';
  const sla = slaOf(t, meta.departments, Date.now());
  const to = (s: TaskStatus, reason = '') => run(() => tasksApi.transition(t._id, s, t.version, reason), STATUS_LABEL[s]);
  const wait = async (s: 'WAITING_CUSTOMER' | 'WAITING_INTERNAL') => {
    const r = await ask({ title: STATUS_LABEL[s], label: s === 'WAITING_CUSTOMER' ? 'รอข้อมูลอะไรจากลูกค้า' : 'รออะไร / รอใคร', required: true });
    if (r) to(s, r);
  };
  const cats = meta.categories.filter((c) => c.department === t.department);
  const firstMs = new Date(t.firstCustomerAt).getTime();

  return shell(
    <>
      <header className="sticky top-0 bg-surface-container-lowest border-b border-surface-container-high/50 px-5 py-4 flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 text-xs text-on-surface-variant">
            <span className="font-bold">#{t.no}</span>
            <DeptPill d={t.department} />
            {t.customerGroupId?.name && <span className="truncate">{t.customerGroupId.name}</span>}
            {t.source === 'sheet' && <span className="truncate rounded-full bg-emerald-500/10 text-emerald-700 px-2 py-0.5">📄 ชีต {t.sourceRef}</span>}
          </div>
          <h2 className="text-lg font-bold text-on-surface mt-1 break-words">{t.title}</h2>
        </div>
        <button onClick={onClose} aria-label="ปิด" className="p-1.5 rounded-lg hover:bg-surface-container text-on-surface-variant">
          <X className="w-5 h-5" />
        </button>
      </header>

      <div className="px-5 py-4 space-y-5 text-sm">
        <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-2 items-center">
          <dt className="text-on-surface-variant">สถานะ</dt>
          <dd><StatusPill s={t.status} /></dd>
          <dt className="text-on-surface-variant">ผู้รับผิดชอบ</dt>
          <dd className="font-semibold">{t.ownerId?.displayName ?? '—'}</dd>
          <dt className="text-on-surface-variant">ความเร่งด่วน</dt>
          <dd>
            <select className={field} disabled={!inDept || !open || busy} value={t.priority}
              onChange={(e) => run(() => tasksApi.edit(t._id, { priority: e.target.value, version: t.version }), 'บันทึกแล้ว')}>
              {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
            </select>
          </dd>
          <dt className="text-on-surface-variant">หมวด</dt>
          <dd>
            <select className={`${field} w-full`} disabled={!inDept || !open || busy} value={t.categoryCode}
              onChange={(e) => run(() => tasksApi.edit(t._id, { categoryCode: e.target.value, version: t.version }), 'บันทึกแล้ว')}>
              <option value="">— ยังไม่ระบุ —</option>
              {cats.map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}
              {t.categoryCode && !cats.some((c) => c.code === t.categoryCode) && <option value={t.categoryCode}>{t.categoryCode}</option>}
            </select>
          </dd>
          <dt className="text-on-surface-variant">ข้อความแรกของลูกค้า</dt>
          <dd>{when(t.firstCustomerAt)} <span className="text-on-surface-variant">(รอมา {dur((t.closedAt ? new Date(t.closedAt).getTime() : Date.now()) - firstMs)})</span></dd>
          <dt className="text-on-surface-variant">รับงาน</dt>
          <dd>{t.assignedAt ? <>{when(t.assignedAt)} <span className="text-on-surface-variant">(หลังข้อความแรก {dur(new Date(t.assignedAt).getTime() - firstMs)})</span></> : '—'}</dd>
          <dt className="text-on-surface-variant">ตอบครั้งแรก</dt>
          <dd>{t.firstResponseAt ? <>{when(t.firstResponseAt)} <span className="text-on-surface-variant">(หลังข้อความแรก {dur(new Date(t.firstResponseAt).getTime() - firstMs)})</span></> : '—'}</dd>
          {sla.level !== 'none' && (<><dt className="text-on-surface-variant">SLA</dt><dd className={SLA_TEXT[sla.level]}>{sla.label}</dd></>)}
          {t.waitReason && (<><dt className="text-on-surface-variant">รอ</dt><dd>{t.waitReason}</dd></>)}
          {t.resolutionNote && (<><dt className="text-on-surface-variant">ผลดำเนินการ</dt><dd className="whitespace-pre-wrap">{t.resolutionNote}</dd></>)}
        </dl>

        {/* ปุ่มตามสถานะ — server ตรวจสิทธิ์ซ้ำทุกครั้ง */}
        <div className="flex flex-wrap gap-2">
          {t.status === 'NEW' && inDept && <Btn kind="primary" disabled={busy} onClick={() => run(() => tasksApi.claim(t._id), 'รับงานแล้ว')}>รับงาน</Btn>}
          {t.status === 'ASSIGNED' && ownerOrHead && <Btn kind="primary" disabled={busy} onClick={() => to('IN_PROGRESS')}>เริ่มทำ</Btn>}
          {t.status === 'IN_PROGRESS' && ownerOrHead && (
            <>
              <Btn kind="primary" disabled={busy} onClick={() => to('RESOLVED')}>แก้แล้ว</Btn>
              <Btn disabled={busy} onClick={() => wait('WAITING_CUSTOMER')}>รอลูกค้า</Btn>
              <Btn disabled={busy} onClick={() => wait('WAITING_INTERNAL')}>รอภายใน</Btn>
            </>
          )}
          {(t.status === 'WAITING_CUSTOMER' || t.status === 'WAITING_INTERNAL') && ownerOrHead && (
            <Btn kind="primary" disabled={busy} onClick={() => to('IN_PROGRESS')}>กลับมาทำต่อ</Btn>
          )}
          {t.status === 'RESOLVED' && ownerOrHead && (
            <>
              <Btn kind="primary" disabled={busy} onClick={async () => {
                const n = await ask({ title: 'ปิดงาน', label: 'ผลการดำเนินการ (จำเป็น)', required: true, multiline: true });
                if (n) run(() => tasksApi.close(t._id, n, t.version), 'ปิดงานแล้ว');
              }}>ปิดงาน</Btn>
              <Btn disabled={busy} onClick={() => to('IN_PROGRESS')}>ยังไม่สำเร็จ</Btn>
            </>
          )}
          {t.status === 'CLOSED' && inDept && (
            <Btn disabled={busy} onClick={async () => {
              const r = await ask({ title: 'เปิดงานใหม่', label: 'เหตุผล', required: true });
              if (r) run(() => tasksApi.reopen(t._id, r, t.version), 'เปิดงานใหม่แล้ว');
            }}>เปิดใหม่</Btn>
          )}
          {ACTIVE_STATUSES.includes(t.status) && (ownerOrHead || (t.status === 'NEW' && inDept)) && (
            <Btn disabled={busy} onClick={async () => {
              const dep = await ask({
                title: 'ส่งต่อฝ่าย', label: 'ฝ่ายปลายทาง',
                options: meta.departments.filter((x) => x.code !== t.department && x.isActive !== false).map((x) => ({ value: x.code, label: x.name })),
              });
              if (!dep) return;
              const r = await ask({ title: 'ส่งต่อฝ่าย', label: 'เหตุผล (เวลา SLA นับต่อ ไม่เริ่มใหม่)', required: true });
              if (r) run(() => tasksApi.transfer(t._id, dep, r, t.version), 'ส่งต่อแล้ว');
            }}>ส่งต่อฝ่าย</Btn>
          )}
          {ACTIVE_STATUSES.includes(t.status) && head && (
            <Btn disabled={busy} onClick={async () => {
              const people = meta.staff.filter((s) => canWork(s, t.department));
              if (!people.length) return toast('ยังไม่มีพนักงานในฝ่ายนี้ — ตั้งได้ที่ "ตั้งค่าทีม"', true);
              const u = await ask({ title: 'มอบงาน', label: 'ให้', options: people.map((p) => ({ value: p.id, label: p.name })) });
              if (u) run(() => tasksApi.assign(t._id, u, t.version), 'มอบงานแล้ว');
            }}>มอบงาน</Btn>
          )}
          {open && head && (
            <Btn kind="danger" disabled={busy} onClick={async () => {
              const r = await ask({ title: 'ยกเลิกงาน', label: 'เหตุผล (เช่น ซ้ำกับงาน #…)', required: true });
              if (r) run(() => tasksApi.cancel(t._id, r, t.version), 'ยกเลิกงานแล้ว');
            }}>ยกเลิกงาน</Btn>
          )}
        </div>

        {t.description && (
          <section>
            <h4 className="text-xs font-bold text-on-surface-variant mb-1">รายละเอียด</h4>
            <p className="whitespace-pre-wrap break-words">{t.description}</p>
          </section>
        )}

        <section>
          <h4 className="text-xs font-bold text-on-surface-variant mb-2">ข้อความจาก LINE ({d.messages.length})</h4>
          {!d.messages.length && <p className="text-on-surface-variant">ไม่มี — สร้างงานเอง</p>}
          <div className="space-y-2">{d.messages.map((m) => <Bubble key={m._id} m={m} />)}</div>
        </section>

        <section>
          <h4 className="text-xs font-bold text-on-surface-variant mb-2">ประวัติ</h4>
          <ol className="space-y-2 border-l-2 border-surface-container-high pl-3">
            {d.events.map((e) => <EventRow key={e._id} e={e} meta={meta} />)}
          </ol>
          {me.role !== 'viewer' && (
            <form className="flex gap-2 mt-3" onSubmit={(e) => {
              e.preventDefault();
              if (note.trim()) run(() => tasksApi.note(t._id, note.trim()), 'บันทึกโน้ตแล้ว').then(() => setNote(''));
            }}>
              <input className={`${field} flex-1`} placeholder="โน้ตภายใน (ลูกค้าไม่เห็น)" value={note} onChange={(e) => setNote(e.target.value)} />
              <Btn disabled={busy || !note.trim()}>บันทึก</Btn>
            </form>
          )}
        </section>
        {t.categoryCode && <p className="text-[11px] text-on-surface-variant">หมวด: {categoryName(meta.categories, t.categoryCode)} · ฝ่าย {deptName(meta.departments, t.department)}</p>}
      </div>
    </>
  );
}

function EventRow({ e, meta }: { e: TaskEventItem; meta: TaskMeta }) {
  const x = e.data as Record<string, string>;
  const detail =
    e.kind === 'transition' || e.kind === 'claim' || e.kind === 'create' ? (e.toStatus ? `→ ${STATUS_LABEL[e.toStatus as TaskStatus] ?? e.toStatus}` : '')
      : e.kind === 'transfer' ? `${deptName(meta.departments, x.from)} → ${deptName(meta.departments, x.to)}`
        : e.kind === 'assign' ? `ให้ ${x.owner ?? ''}`
          : e.kind === 'edit' ? (Array.isArray(e.data.fields) ? (e.data.fields as string[]).join(', ') : '') : '';
  const text = x.reason || x.note || '';
  return (
    <li className="text-xs">
      <span className="text-on-surface-variant">{when(e.at)}</span> <b>{e.actorName}</b> {KIND[e.kind] ?? e.kind} {detail}
      {text && <div className="mt-1 whitespace-pre-wrap rounded-lg bg-surface-container px-2 py-1 text-on-surface">{text}</div>}
    </li>
  );
}

/** One LINE message (also used by the new-task picker with a checkbox). */
export function Bubble({ m, selected, onToggle }: { m: TaskMessage; selected?: boolean; onToggle?: () => void }) {
  const staff = m.senderType === 'employee';
  const img = m.messageType === 'image' && (m.mediaId?.url || m.mediaId?.data)
    ? m.mediaId.url ?? `data:${m.mediaId.mimeType};base64,${m.mediaId.data}` : null;
  return (
    <div
      onClick={onToggle}
      className={`flex gap-2 rounded-xl px-3 py-2 border ${selected ? 'border-primary bg-primary/5' : 'border-surface-container-high/50'} ${
        staff ? 'bg-surface-container' : ''} ${onToggle ? 'cursor-pointer' : ''}`}
    >
      {onToggle && <input type="checkbox" checked={!!selected} readOnly className="mt-1" aria-label="เลือกข้อความ" />}
      <div className="min-w-0 flex-1">
        <div className="text-[11px] text-on-surface-variant">
          {staff ? `พนักงาน: ${m.senderDisplayName}` : m.senderDisplayName} · {when(m.timestamp)}
        </div>
        {m.messageType === 'text' ? <div className="whitespace-pre-wrap break-words">{m.textContent}</div>
          : img ? <a href={img} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={img} alt="รูปจากลูกค้า" loading="lazy" className="max-w-[220px] max-h-[220px] rounded-lg object-contain" />
            </a>
            : <i className="text-on-surface-variant">[{m.messageType}]</i>}
      </div>
    </div>
  );
}
