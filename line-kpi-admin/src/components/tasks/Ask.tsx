'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';

/** A small prompt dialog (replaces window.prompt): text, long text, or a choice. */
export interface AskOptions {
  title: string;
  label: string;
  required?: boolean;
  multiline?: boolean;
  options?: { value: string; label: string }[];
}
type Pending = AskOptions & { resolve: (v: string | null) => void };

const AskCtx = createContext<(a: AskOptions) => Promise<string | null>>(async () => null);
export const useAsk = () => useContext(AskCtx);

export function AskProvider({ children }: { children: ReactNode }) {
  const [p, setP] = useState<Pending | null>(null);
  const [v, setV] = useState('');
  const ask = (a: AskOptions) =>
    new Promise<string | null>((resolve) => {
      setV(a.options?.[0]?.value ?? '');
      setP({ ...a, resolve });
    });
  const done = (val: string | null) => {
    p?.resolve(val);
    setP(null);
  };
  const field = 'w-full rounded-xl border border-surface-container-high bg-surface-container-lowest px-3 py-2 text-sm text-on-surface';

  return (
    <AskCtx.Provider value={ask}>
      {children}
      {p && (
        <div className="fixed inset-0 z-[60] bg-black/40 flex items-center justify-center p-4" onMouseDown={() => done(null)}>
          <form
            className="w-full max-w-md rounded-2xl bg-surface-container-lowest p-5 shadow-xl space-y-3"
            onMouseDown={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              if (!p.required || v.trim()) done(v.trim());
            }}
          >
            <h3 className="text-base font-bold text-on-surface">{p.title}</h3>
            <label className="block text-xs text-on-surface-variant space-y-1">
              <span>{p.label}</span>
              {p.options ? (
                <select autoFocus className={field} value={v} onChange={(e) => setV(e.target.value)}>
                  {p.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              ) : p.multiline ? (
                <textarea autoFocus rows={4} className={field} value={v} onChange={(e) => setV(e.target.value)} />
              ) : (
                <input autoFocus className={field} value={v} onChange={(e) => setV(e.target.value)} />
              )}
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className="px-4 py-2 rounded-xl text-sm text-on-surface-variant hover:bg-surface-container" onClick={() => done(null)}>
                ยกเลิก
              </button>
              <button type="submit" disabled={!!p.required && !v.trim()} className="px-4 py-2 rounded-xl text-sm font-bold bg-primary text-on-primary disabled:opacity-40">
                ตกลง
              </button>
            </div>
          </form>
        </div>
      )}
    </AskCtx.Provider>
  );
}
