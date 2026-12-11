'use client';

import { useState } from 'react';
import { Trophy } from 'lucide-react';
import { todayISO } from '@/lib/utils';
import { TaskKpiPanel } from '@/components/TaskKpiPanel';

/** รายงาน → KPI งานรายคน (from the task board) */
export default function KpiPage() {
  const [date, setDate] = useState(todayISO());
  return (
    <div className="p-6 space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-primary/10 rounded-xl flex items-center justify-center">
            <Trophy className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-headline font-extrabold text-on-surface">KPI งานรายคน</h1>
            <p className="text-xs text-on-surface-variant mt-1">ใครรับงาน ปิดงาน ทัน SLA เท่าไหร่ จากบอร์ดงาน</p>
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm text-on-surface-variant">
          ถึงวันที่
          <input
            type="date"
            value={date}
            max={todayISO()}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className="bg-surface-container border border-surface-container-high rounded-xl px-3 py-2 text-sm text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/30"
          />
        </label>
      </div>
      <TaskKpiPanel date={date} />
    </div>
  );
}
