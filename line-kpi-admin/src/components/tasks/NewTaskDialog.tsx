'use client';

import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { groupsApi, messagesApi, tasksApi } from '@/lib/api';
import type { CustomerGroup } from '@/types/api';
import { PRIORITIES, PRIORITY_LABEL, canWork, isHeadOf, type Department, type TaskMessage, type TaskMeta } from '@/lib/tasks';
import { Bubble } from './TaskDrawer';
import { Btn, field } from './ui';

const PAGE = 50;

/** Create a task: optionally pick a LINE group and tick the customer's messages as evidence. */
export function NewTaskDialog({ meta, onClose, onCreated, toast }: {
  meta: TaskMeta;
  onClose: () => void;
  onCreated: (id: string) => void;
  toast: (msg: string, error?: boolean) => void;
}) {
  const me = meta.me;
  const myDepts = meta.departments.filter((d) => d.isActive !== false && canWork(me, d.code));
  const [department, setDepartment] = useState<Department | ''>(myDepts[0]?.code ?? '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categoryCode, setCategoryCode] = useState('');
  const [priority, setPriority] = useState('NORMAL');
  const [ownerId, setOwnerId] = useState('');
  const [groups, setGroups] = useState<CustomerGroup[]>([]);
  const [groupId, setGroupId] = useState('');
  const [messages, setMessages] = useState<TaskMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    groupsApi.list().then((g) => setGroups(g.filter((x) => x.isActive))).catch(() => setGroups([]));
  }, []);

  useEffect(() => {
    setMessages([]);
    setPicked(new Set());
    if (!groupId) return;
    messagesApi.listByGroup({ groupId, limit: PAGE })
      .then((m) => { setMessages(m as unknown as TaskMessage[]); setHasMore(m.length === PAGE); })
      .catch((e: Error) => toast(e.message, true));
  }, [groupId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function older() {
    if (!messages.length) return;
    const m = await messagesApi.listByGroup({ groupId, limit: PAGE, before: messages[0].timestamp });
    setMessages((cur) => [...(m as unknown as TaskMessage[]), ...cur]);
    setHasMore(m.length === PAGE);
  }

  const cats = meta.categories.filter((c) => c.department === department);
  // ผู้รับผิดชอบ: ว่าง = เข้าคิวฝ่าย · ตัวเอง = รับเลย · คนอื่น = เฉพาะหัวหน้าฝ่าย/ผู้ดูแล
  const owners = useMemo(() => {
    if (!department) return [];
    if (isHeadOf(me, department)) return meta.staff.filter((s) => canWork(s, department));
    return canWork(me, department) ? [me] : [];
  }, [department, me, meta.staff]);

  function toggle(id: string) {
    setPicked((cur) => {
      const n = new Set(cur);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!department || !title.trim()) return;
    setBusy(true);
    try {
      const r = await tasksApi.create({
        department, title: title.trim(), description: description.trim(), categoryCode, priority,
        messageIds: Array.from(picked), ownerId: ownerId || undefined,
      });
      toast(`สร้างงาน #${r.no} แล้ว`);
      onCreated(r.id);
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  // ใช้ข้อความแรกที่เลือกเป็นหัวข้อ ถ้ายังไม่ได้พิมพ์
  useEffect(() => {
    if (title || !picked.size) return;
    const first = messages.find((m) => picked.has(m._id) && m.messageType === 'text');
    if (first?.textContent) setTitle(first.textContent.slice(0, 120));
  }, [picked]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/40 p-4" onMouseDown={onClose}>
      <form onSubmit={submit} onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-3xl rounded-2xl bg-surface-container-lowest shadow-2xl my-6">
        <header className="flex items-center justify-between px-5 py-4 border-b border-surface-container-high/50">
          <h2 className="text-lg font-bold text-on-surface">สร้างงานใหม่</h2>
          <button type="button" onClick={onClose} aria-label="ปิด" className="p-1.5 rounded-lg hover:bg-surface-container text-on-surface-variant">
            <X className="w-5 h-5" />
          </button>
        </header>

        <div className="grid md:grid-cols-2 gap-5 p-5 text-sm">
          <div className="space-y-3">
            {!myDepts.length && (
              <p className="rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300 px-3 py-2">
                คุณยังไม่ได้อยู่ฝ่ายไหน — ให้ผู้ดูแลตั้งที่ &quot;ตั้งค่าทีม&quot; ก่อน
              </p>
            )}
            <label className="block space-y-1">
              <span className="text-xs text-on-surface-variant">ฝ่าย</span>
              <select className={`${field} w-full`} value={department} required
                onChange={(e) => { setDepartment(e.target.value as Department); setCategoryCode(''); setOwnerId(''); }}>
                {myDepts.map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-on-surface-variant">หัวข้องาน</span>
              <input className={`${field} w-full`} value={title} maxLength={200} required onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-on-surface-variant">รายละเอียด</span>
              <textarea className={`${field} w-full`} rows={4} value={description} onChange={(e) => setDescription(e.target.value)} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs text-on-surface-variant">หมวด</span>
                <select className={`${field} w-full`} value={categoryCode} onChange={(e) => setCategoryCode(e.target.value)}>
                  <option value="">— ยังไม่ระบุ —</option>
                  {cats.map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-on-surface-variant">ความเร่งด่วน</span>
                <select className={`${field} w-full`} value={priority} onChange={(e) => setPriority(e.target.value)}>
                  {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
                </select>
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs text-on-surface-variant">ผู้รับผิดชอบ</span>
              <select className={`${field} w-full`} value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
                <option value="">— เข้าคิวฝ่าย (ให้คนในฝ่ายกดรับ) —</option>
                {owners.map((s) => <option key={s.id} value={s.id}>{s.id === me.id ? `ฉันรับเอง (${s.name})` : s.name}</option>)}
              </select>
            </label>
          </div>

          <div className="space-y-2 min-w-0">
            <label className="block space-y-1">
              <span className="text-xs text-on-surface-variant">แนบข้อความจากกลุ่ม LINE (ไม่บังคับ)</span>
              <select className={`${field} w-full`} value={groupId} onChange={(e) => setGroupId(e.target.value)}>
                <option value="">— ไม่แนบ —</option>
                {groups.map((g) => <option key={g._id} value={g._id}>{g.name}</option>)}
              </select>
            </label>
            {groupId && (
              <div className="max-h-[26rem] overflow-y-auto space-y-2 pr-1">
                {hasMore && <Btn type="button" kind="ghost" className="w-full justify-center" onClick={older}>โหลดข้อความเก่ากว่านี้</Btn>}
                {!messages.length && <p className="text-on-surface-variant">ยังไม่มีข้อความ</p>}
                {messages.map((m) => <Bubble key={m._id} m={m} selected={picked.has(m._id)} onToggle={() => toggle(m._id)} />)}
              </div>
            )}
            {picked.size > 0 && <p className="text-xs text-primary font-semibold">เลือกแล้ว {picked.size} ข้อความ</p>}
          </div>
        </div>

        <footer className="flex justify-end gap-2 px-5 py-4 border-t border-surface-container-high/50">
          <Btn type="button" kind="ghost" onClick={onClose}>ยกเลิก</Btn>
          <Btn type="submit" kind="primary" disabled={busy || !department || !title.trim()}>สร้างงาน</Btn>
        </footer>
      </form>
    </div>
  );
}
