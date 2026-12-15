'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { Department, Priority, SlaLevel, TaskStatus } from '@/lib/tasks';
import { PRIORITY_LABEL, STATUS_LABEL } from '@/lib/tasks';

/** Shared look for the task board pages */
export const field = 'rounded-xl border border-surface-container-high bg-surface-container-lowest px-3 py-2 text-sm text-on-surface';

/** Pill classes per DEPARTMENT_COLORS name — written out in full so Tailwind keeps them */
export const COLOR_CLASS: Record<string, string> = {
  sky: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  violet: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  emerald: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  amber: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  rose: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  teal: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',
  indigo: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
  orange: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
};
/** Solid dots for the color picker: the pale pill backgrounds are too alike to choose between */
export const COLOR_DOT: Record<string, string> = {
  sky: 'bg-sky-500', violet: 'bg-violet-500', emerald: 'bg-emerald-500', amber: 'bg-amber-400',
  rose: 'bg-rose-500', teal: 'bg-teal-700', indigo: 'bg-indigo-700', orange: 'bg-orange-500',
};
const GREY = 'bg-surface-container-high text-on-surface-variant';
/** department code → color name; filled from meta.departments (registerDepartmentColors), seeds known up front */
let deptColor: Record<string, string> = { IT: 'sky', ACC: 'violet', CS: 'emerald' };
export function registerDepartmentColors(list: { code: string; color: string }[]): void {
  deptColor = Object.fromEntries(list.map((d) => [d.code, d.color]));
}
const PRIO_COLOR: Record<Priority, string> = {
  LOW: 'bg-surface-container-high text-on-surface-variant',
  NORMAL: 'bg-surface-container-high text-on-surface-variant',
  HIGH: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  URGENT: 'bg-red-500/15 text-red-600 dark:text-red-400',
};
const STATUS_COLOR: Partial<Record<TaskStatus, string>> = {
  NEW: 'bg-primary/10 text-primary',
  WAITING_CUSTOMER: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  WAITING_INTERNAL: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  RESOLVED: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  CLOSED: 'bg-surface-container-high text-on-surface-variant',
  CANCELLED: 'bg-surface-container-high text-on-surface-variant line-through',
};
export const SLA_TEXT: Record<SlaLevel, string> = {
  ok: 'text-on-surface-variant',
  warn: 'text-amber-600 dark:text-amber-400 font-semibold',
  late: 'text-red-600 dark:text-red-400 font-semibold',
  none: 'text-on-surface-variant',
};
export const SLA_BORDER: Record<SlaLevel, string> = {
  ok: 'border-l-transparent',
  warn: 'border-l-amber-500',
  late: 'border-l-red-500',
  none: 'border-l-transparent',
};

export function Pill({ className, children }: { className?: string; children: ReactNode }) {
  return <span className={cn('text-[10px] font-bold rounded-full px-2 py-0.5 whitespace-nowrap', className)}>{children}</span>;
}
export const DeptPill = ({ d }: { d: Department }) => <Pill className={COLOR_CLASS[deptColor[d] ?? ''] ?? GREY}>{d}</Pill>;
export const PrioPill = ({ p }: { p: Priority }) => <Pill className={PRIO_COLOR[p]}>{PRIORITY_LABEL[p]}</Pill>;
export const StatusPill = ({ s }: { s: TaskStatus }) => (
  <Pill className={STATUS_COLOR[s] ?? 'bg-secondary text-secondary-foreground'}>{STATUS_LABEL[s]}</Pill>
);

export function Btn({ kind = 'default', className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'default' | 'danger' | 'ghost' }) {
  return (
    <button
      {...props}
      className={cn(
        'px-3 py-1.5 rounded-xl text-sm font-semibold transition-all active:scale-95 disabled:opacity-40 disabled:pointer-events-none inline-flex items-center gap-1.5',
        kind === 'primary' && 'bg-primary text-on-primary hover:shadow-lg hover:shadow-primary/20',
        kind === 'default' && 'bg-surface-container text-on-surface hover:bg-surface-container-high',
        kind === 'danger' && 'bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20',
        kind === 'ghost' && 'text-on-surface-variant hover:bg-surface-container',
        className
      )}
    />
  );
}
