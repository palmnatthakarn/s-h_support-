'use client';

import { useEffect, useState } from 'react';
import { Loader2, Plus, X } from 'lucide-react';
import { holidaysApi, type HolidayInfo } from '@/lib/api';
import { cn } from '@/lib/utils';

const WEEKDAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const field = 'bg-surface-container border border-surface-container-high rounded-xl px-3 py-2 text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/30';

/** ตั้งค่าระบบ → วันหยุด (task 046): chats that come in on these days are not urgent until the next working day */
export function HolidaySettingsSection() {
  const [saved, setSaved] = useState<HolidayInfo | null>(null);
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [dates, setDates] = useState<{ date: string; name: string }[]>([]);
  const [add, setAdd] = useState({ date: '', name: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = (h: HolidayInfo) => { setSaved(h); setWeekdays(h.weekdays); setDates(h.dates); };
  useEffect(() => { holidaysApi.get().then(load).catch((e) => setError(e instanceof Error ? e.message : 'โหลดไม่สำเร็จ')); }, []);

  const dirty = !!saved && (weekdays.join() !== saved.weekdays.join() || JSON.stringify(dates) !== JSON.stringify(saved.dates));

  async function save() {
    setBusy(true); setError(''); setMsg('');
    try {
      load(await holidaysApi.save({ weekdays, dates }));
      setMsg('บันทึกวันหยุดแล้ว');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  }

  function addDate() {
    if (!add.date) return;
    setDates((d) => [...d.filter((x) => x.date !== add.date), { date: add.date, name: add.name.trim() }].sort((a, b) => a.date.localeCompare(b.date)));
    setAdd({ date: '', name: '' });
  }

  return (
    <section className="bg-surface-container-lowest rounded-3xl border border-surface-container-high/40 p-5 space-y-4">
      <div>
        <h2 className="font-headline font-bold text-on-surface">วันหยุด</h2>
        <p className="text-xs text-on-surface-variant mt-1">
          ลูกค้าทักมาในวันหยุด จอ Monitor และบทสนทนาจะแสดงเป็น <b className="text-emerald-600">ปกติ</b> ไม่ขึ้นด่วน —
          ถ้ายังไม่มีใครตอบ จะเริ่มนับเวลารอตั้งแต่ 00:00 ของวันทำงานถัดไป
          {saved?.todayIsHoliday && <span className="ml-1 font-semibold text-primary">· วันนี้เป็นวันหยุด ({saved.todayName})</span>}
        </p>
      </div>
      {!saved ? (
        error ? <p className="text-sm text-red-500">{error}</p> : <Loader2 className="size-5 animate-spin" />
      ) : (
        <>
          <div>
            <div className="text-xs font-bold text-on-surface-variant mb-2">หยุดทุกสัปดาห์</div>
            <div className="flex flex-wrap gap-2">
              {WEEKDAYS.map((label, i) => {
                const on = weekdays.includes(i);
                return (
                  <button key={i} type="button" aria-pressed={on}
                    onClick={() => setWeekdays((w) => (on ? w.filter((x) => x !== i) : [...w, i].sort()))}
                    className={cn('px-3 py-1.5 rounded-xl text-sm font-semibold border', on ? 'bg-primary text-on-primary border-primary' : 'bg-surface-container border-surface-container-high text-on-surface')}>
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <div className="text-xs font-bold text-on-surface-variant mb-2">วันหยุดพิเศษ (เช่น วันหยุดนักขัตฤกษ์)</div>
            <div className="flex flex-wrap items-center gap-2">
              <input type="date" className={field} value={add.date} onChange={(e) => setAdd({ ...add, date: e.target.value })} aria-label="วันที่" />
              <input className={`${field} w-56`} placeholder="ชื่อวันหยุด (ไม่บังคับ)" maxLength={60} value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} />
              <button type="button" onClick={addDate} disabled={!add.date} className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-sm font-bold bg-surface-container border border-surface-container-high disabled:opacity-40">
                <Plus className="size-4" /> เพิ่ม
              </button>
            </div>
            {dates.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-2">
                {dates.map((d) => (
                  <li key={d.date} className="inline-flex items-center gap-1.5 rounded-full bg-surface-container px-3 py-1 text-sm">
                    <span className="font-semibold">{d.date}</span>{d.name && <span className="text-on-surface-variant">{d.name}</span>}
                    <button type="button" aria-label={`ลบ ${d.date}`} onClick={() => setDates((x) => x.filter((y) => y.date !== d.date))}><X className="size-3.5" /></button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex items-center gap-3">
            <button type="button" onClick={save} disabled={!dirty || busy} className="px-4 py-2 rounded-xl bg-primary text-on-primary text-sm font-bold disabled:opacity-40">
              {busy ? <Loader2 className="size-4 animate-spin" /> : 'บันทึก'}
            </button>
            {msg && <span className="text-sm text-emerald-600">{msg}</span>}
            {error && <span className="text-sm text-red-500">{error}</span>}
          </div>
        </>
      )}
    </section>
  );
}
