'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { employeesApi, tasksApi } from '@/lib/api';
import type { EmployeeCandidate } from '@/types/api';
import { formatDateTime } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

/** used when the task-board list cannot be read (no `tasks` permission) */
const FALLBACK_DEPTS = ['IT', 'ACC', 'CS'];

/**
 * "ซิงค์จากแชท": lists everyone who wrote in a LINE group and is not an employee yet.
 * Tick who is staff, pick a department, save → added with the groups they wrote in.
 */
export function SyncFromChatDialog({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const [rows, setRows] = useState<EmployeeCandidate[] | null>(null);
  const [picked, setPicked] = useState<Record<string, string>>({}); // lineUserId → department
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState('');
  const [depts, setDepts] = useState<string[]>(FALLBACK_DEPTS);

  useEffect(() => {
    if (!open) return;
    setRows(null); setPicked({}); setError(''); setDone('');
    employeesApi.candidates().then(setRows).catch((e) => setError(e instanceof Error ? e.message : 'โหลดไม่สำเร็จ'));
    // departments are data since task 050
    tasksApi.meta().then((m) => setDepts(m.departments.filter((d) => d.isActive !== false).map((d) => d.code))).catch(() => {});
  }, [open]);

  const toggle = (id: string) =>
    setPicked((p) => {
      const n = { ...p };
      if (id in n) delete n[id]; else n[id] = '';
      return n;
    });

  async function save() {
    if (!rows) return;
    const items = rows.filter((r) => r.lineUserId in picked)
      .map((r) => ({ lineUserId: r.lineUserId, name: r.name, department: picked[r.lineUserId] || undefined }));
    if (!items.length) return;
    setSaving(true); setError('');
    try {
      const r = await employeesApi.bulkAdd(items);
      setDone(`เพิ่มพนักงาน ${r.created.length} คน${r.skipped.length ? ` · ข้าม ${r.skipped.length} คน (มีอยู่แล้ว/ข้อมูลไม่ครบ)` : ''}`);
      onSaved();
      setRows((rs) => rs?.filter((x) => !(x.lineUserId in picked)) ?? null);
      setPicked({});
    } catch (e) {
      setError(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  }

  const count = Object.keys(picked).length;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="rounded-3xl sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="font-headline">ซิงค์พนักงานจากแชท LINE</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-on-surface-variant">
          รายชื่อคนที่พิมพ์ในกลุ่ม LINE (90 วันล่าสุด) ที่ยังไม่ได้เป็นพนักงาน — ติ๊กคนที่เป็นพนักงาน เลือกฝ่าย แล้วกดเพิ่ม
          ระบบจะใส่กลุ่มที่เขาพิมพ์ให้เป็นกลุ่มที่ดูแล · ป้าย <span className="text-amber-600 font-semibold">น่าจะเป็นพนักงาน</span> = ชื่อขึ้นต้น S@H หรือพิมพ์ในหลายกลุ่ม
        </p>
        {error && <p className="text-sm text-red-500">{error}</p>}
        {done && <p className="text-sm text-emerald-600">{done}</p>}
        <div className="max-h-[55vh] overflow-y-auto rounded-2xl border border-surface-container-high/40">
          {!rows ? (
            <div className="p-6 flex justify-center"><Loader2 className="h-5 w-5 animate-spin" /></div>
          ) : rows.length === 0 ? (
            <p className="p-6 text-center text-on-surface-variant">ไม่มีรายชื่อใหม่ — ทุกคนที่พิมพ์ในกลุ่มถูกจัดแล้ว</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-surface-container-low">
                <tr className="text-left text-[10px] font-bold text-on-surface-variant uppercase tracking-wider">
                  <th className="px-3 py-2 w-8" />
                  <th className="px-3 py-2">ชื่อ LINE</th>
                  <th className="px-3 py-2">กลุ่มที่พิมพ์</th>
                  <th className="px-3 py-2">ข้อความ</th>
                  <th className="px-3 py-2">ล่าสุด</th>
                  <th className="px-3 py-2">ฝ่าย</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const on = r.lineUserId in picked;
                  return (
                    <tr key={r.lineUserId} className={on ? 'bg-primary/5' : 'border-t border-surface-container-low/60'}>
                      <td className="px-3 py-2">
                        <input type="checkbox" checked={on} onChange={() => toggle(r.lineUserId)} aria-label={`เลือก ${r.name}`} />
                      </td>
                      <td className="px-3 py-2 text-on-surface">
                        <button type="button" onClick={() => toggle(r.lineUserId)} className="text-left">{r.name}</button>
                        {r.likelyStaff && <span className="ml-2 text-[10px] font-bold text-amber-600 bg-amber-100 dark:bg-amber-900/30 px-1.5 py-0.5 rounded-full">น่าจะเป็นพนักงาน</span>}
                      </td>
                      <td className="px-3 py-2 text-on-surface-variant">{r.groups.map((g) => g.name).join(', ')}</td>
                      <td className="px-3 py-2 text-on-surface-variant">{r.messageCount}</td>
                      <td className="px-3 py-2 text-on-surface-variant whitespace-nowrap">{formatDateTime(r.lastAt)}</td>
                      <td className="px-3 py-2">
                        <select
                          value={picked[r.lineUserId] ?? ''}
                          disabled={!on}
                          onChange={(e) => setPicked((p) => ({ ...p, [r.lineUserId]: e.target.value }))}
                          className="rounded-lg bg-surface-container-lowest border border-surface-container-high/30 px-2 py-1 text-sm disabled:opacity-40"
                        >
                          {['', ...depts].map((d) => <option key={d} value={d}>{d || '—'}</option>)}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} className="rounded-xl">ปิด</Button>
          <Button type="button" onClick={save} disabled={saving || count === 0} className="bg-primary text-on-primary rounded-xl font-bold">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : `เพิ่มเป็นพนักงาน (${count})`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
