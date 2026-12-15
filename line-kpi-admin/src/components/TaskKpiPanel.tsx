'use client';

import { useEffect, useState } from 'react';
import { Loader2, Download } from 'lucide-react';
import { tasksApi } from '@/lib/api';
import type { TaskKpiReport } from '@/lib/tasks';
import { cn } from '@/lib/utils';

type Range = 'day' | 'week' | 'month';
const RANGE_LABEL: Record<Range, string> = { day: 'วันที่เลือก', week: '7 วัน', month: 'เดือนนี้' };

const shift = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
function rangeOf(r: Range, date: string): [string, string] {
  if (r === 'week') return [shift(date, -6), date];
  if (r === 'month') return [`${date.slice(0, 7)}-01`, date];
  return [date, date];
}
const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '–');
const dur = (m: number | null) => (m === null ? '–' : m < 60 ? `${m} นาที` : m < 1440 ? `${(m / 60).toFixed(1)} ชม.` : `${(m / 1440).toFixed(1)} วัน`);

/** "KPI งานรายคน" on สรุปรายวัน: who took how many board tasks, closed how many, on time or not. */
export function TaskKpiPanel({ date }: { date: string }) {
  const [range, setRange] = useState<Range>('day');
  const [data, setData] = useState<TaskKpiReport | null>(null);
  const [error, setError] = useState('');
  const [hidden, setHidden] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const [from, to] = rangeOf(range, date);
    setLoading(true); setError('');
    tasksApi.kpi(from, to)
      .then(setData)
      .catch((e: unknown) => {
        const msg = e instanceof Error ? e.message : '';
        if (/403|สิทธิ์|forbidden/i.test(msg)) setHidden(true); else setError(msg || 'โหลดไม่สำเร็จ');
      })
      .finally(() => setLoading(false));
  }, [range, date]);

  if (hidden) return null;

  function exportCsv() {
    if (!data) return;
    const codes = data.departments.map((d) => d.code);
    const head = ['ชื่อ', 'รับงาน', 'รับทัน SLA', 'ปิดงาน', 'ปิดทัน SLA', 'เวลาปิดเฉลี่ย (นาที)', 'ค้างอยู่ตอนนี้', ...codes];
    const rows = data.people.map((p) => [p.name, p.received, p.receivedOnTime, p.closed, p.closedOnTime, p.avgResolveMin ?? '', p.openNow,
      ...codes.map((c) => p.byDepartment[c] ?? 0)]);
    const csv = [head, ...rows].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `task-kpi_${data.from}_${data.to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <section className="rounded-3xl bg-surface-container-lowest border border-surface-container-high/40 p-5 space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-lg font-headline font-extrabold text-on-surface">สรุปรายคน</h2>
          <p className="text-xs text-on-surface-variant">
            จากบอร์ดงาน{data ? ` · ${data.from === data.to ? data.from : `${data.from} ถึง ${data.to}`}` : ''} · รับงาน = กดรับเองหรือถูกมอบ · ปิดงานนับให้เจ้าของงาน · ทัน SLA ตามเวลาของแต่ละฝ่าย
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-xl bg-surface-container p-1">
            {(Object.keys(RANGE_LABEL) as Range[]).map((r) => (
              <button key={r} type="button" onClick={() => setRange(r)}
                className={cn('px-3 py-1 rounded-lg text-xs font-bold', range === r ? 'bg-primary text-on-primary' : 'text-on-surface-variant')}>
                {RANGE_LABEL[r]}
              </button>
            ))}
          </div>
          <button type="button" onClick={exportCsv} disabled={!data?.people.length}
            className="inline-flex items-center gap-1 rounded-xl border border-surface-container-high px-3 py-1.5 text-xs font-bold disabled:opacity-40">
            <Download className="size-3.5" /> CSV
          </button>
        </div>
      </div>

      {error && <p className="text-sm text-red-500">{error}</p>}
      {loading && !data ? (
        <div className="flex justify-center p-6"><Loader2 className="size-5 animate-spin" /></div>
      ) : data && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {data.departments.map((d) => (
              <div key={d.code} className="rounded-2xl bg-surface-container-low px-4 py-3 text-sm">
                <div className="font-bold text-on-surface">{d.name}</div>
                <div className="text-on-surface-variant text-xs mt-1">
                  งานเข้า <b className="text-on-surface">{d.created}</b> · ปิด <b className="text-on-surface">{d.closed}</b> · ยังไม่มีคนรับตอนนี้{' '}
                  <b className={d.unassignedNow ? 'text-red-500' : 'text-on-surface'}>{d.unassignedNow}</b>
                </div>
              </div>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className={cn('w-full text-sm', loading && 'opacity-50')}>
              <thead>
                <tr className="text-left text-[10px] font-bold text-on-surface-variant uppercase tracking-wider border-b border-surface-container-high/40">
                  <th className="px-3 py-2">ชื่อ</th>
                  <th className="px-3 py-2 text-right">รับงาน</th>
                  <th className="px-3 py-2 text-right">รับทัน SLA</th>
                  <th className="px-3 py-2 text-right">ปิดงาน</th>
                  <th className="px-3 py-2 text-right">ปิดทัน SLA</th>
                  <th className="px-3 py-2 text-right">เวลาปิดเฉลี่ย</th>
                  <th className="px-3 py-2 text-right">ค้างอยู่ตอนนี้</th>
                  <th className="px-3 py-2">ฝ่าย</th>
                </tr>
              </thead>
              <tbody>
                {data.people.length === 0 ? (
                  <tr><td colSpan={8} className="px-3 py-6 text-center text-on-surface-variant">ยังไม่มีใครรับหรือปิดงานในช่วงนี้</td></tr>
                ) : data.people.map((p) => (
                  <tr key={p.userId} className="border-b border-surface-container-low/60">
                    <td className="px-3 py-2 font-semibold text-on-surface">{p.name}</td>
                    <td className="px-3 py-2 text-right font-bold">{p.received}</td>
                    <td className="px-3 py-2 text-right">{pct(p.receivedOnTime, p.received)}</td>
                    <td className="px-3 py-2 text-right font-bold">{p.closed}</td>
                    <td className="px-3 py-2 text-right">{pct(p.closedOnTime, p.closed)}</td>
                    <td className="px-3 py-2 text-right">{dur(p.avgResolveMin)}</td>
                    <td className="px-3 py-2 text-right">{p.openNow}</td>
                    <td className="px-3 py-2 text-xs text-on-surface-variant">
                      {Object.entries(p.byDepartment).map(([k, v]) => `${k} ${v}`).join(' · ') || '–'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
