'use client';

import { useEffect, useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { tasksApi } from '@/lib/api';
import {
  activeDepartments, when, type Department, type DepartmentInfo, type SheetColumnKey, type SheetsData, type SheetSourceInfo,
} from '@/lib/tasks';
import { Btn, field } from './ui';

const COLUMN_LABEL: Record<SheetColumnKey, string> = {
  title: 'หัวข้อ',
  detail: 'รายละเอียด',
  requester: 'ผู้แจ้ง / ร้าน',
  department: 'ฝ่าย',
  priority: 'ความเร่งด่วน',
};
const FROM_LABEL = { tab: 'ตามแท็บ', column: 'จากคอลัมน์', ai: 'AI เลือก', default: 'ฝ่ายตั้งต้น' } as const;

/** Apps Script the user pastes into the sheet (Extensions → Apps Script). The secret is pasted by the user. */
export interface DateFill { header: string; column: string; requires: string[] }

export function appsScript(url: string, token: string, gid: number | null, date: DateFill): string {
  return `// ส่งแถวใหม่ในชีตนี้ไปเป็นงานในบอร์ดงาน (SMLLineCRM)
// วิธีติดตั้ง: วางทั้งหมดนี้แทนโค้ดเดิม → บันทึก → เลือกฟังก์ชัน setup → กด Run → อนุญาตสิทธิ์
const WEBHOOK_URL = '${url}';
const TOKEN = '${token || 'วางรหัสลับที่นี่'}';
const SHEET_GID = ${gid ?? 'null'};  // รับงานเฉพาะแท็บนี้ (gid ในลิงก์ของแท็บ)
const STATUS_HEADER = 'เลขงาน';  // สคริปต์เขียนเลขงานกลับในคอลัมน์นี้ แถวที่มี #เลข แล้วจะไม่ถูกส่งซ้ำ
const OLD_MARK = 'ข้อมูลเดิม';     // แถวที่มีอยู่ก่อนติดตั้ง: ไม่ส่ง (ลบคำนี้ออกถ้าอยากให้แถวนั้นเข้าเป็นงาน)
// วันที่: แถวที่ช่องวันที่ว่าง แต่คอลัมน์ใน DATE_FILL_REQUIRES กรอกครบ ใช้วันที่ล่าสุดที่อยู่ด้านบน (ถือว่าเป็นวันเดียวกัน)
const DATE_HEADER = ${JSON.stringify(date.header || 'DATE')};
const DATE_COLUMN = ${JSON.stringify(date.column.toUpperCase())};  // ใช้คอลัมน์นี้เป็นวันที่เมื่อหัวคอลัมน์ว่าง ('' = ไม่ใช้)
const DATE_FILL_REQUIRES = ${JSON.stringify(date.requires)};

// รันครั้งเดียวตอนติดตั้ง: แถวที่มีอยู่แล้วทั้งหมดถูกทำเครื่องหมาย "ข้อมูลเดิม" แล้วเริ่มรับเฉพาะแถวใหม่
function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  const sh = tab_();
  const data = sh.getDataRange().getDisplayValues();
  const col = statusCol_(sh, data);
  let marked = 0;
  for (let r = 1; r < data.length; r++) {
    const hasData = data[r].some(function (v, i) { return i !== col && v !== ''; });
    if (hasData && !String(data[r][col] || '')) { sh.getRange(r + 1, col + 1).setValue(OLD_MARK); marked++; }
  }
  const ss = SpreadsheetApp.getActive();
  ScriptApp.newTrigger('onFormSubmitSend').forSpreadsheet(ss).onFormSubmit().create();
  ScriptApp.newTrigger('sendPendingRows').timeBased().everyMinutes(1).create();
  Logger.log('ติดตั้งแล้ว · ทำเครื่องหมายข้อมูลเดิม ' + marked + ' แถว · แถวใหม่จากนี้จะเข้าเป็นงาน');
}

function tab_() {
  const ss = SpreadsheetApp.getActive();
  const sh = SHEET_GID === null ? ss.getSheets()[0]
    : ss.getSheets().filter(function (s) { return s.getSheetId() === SHEET_GID; })[0];
  if (!sh) throw new Error('ไม่พบแท็บ gid=' + SHEET_GID + ' (แท็บที่มี: ' + ss.getSheets().map(function (s) { return s.getName() + '=' + s.getSheetId(); }).join(', ') + ')');
  return sh;
}

// ตำแหน่งคอลัมน์วันที่ (-1 = ไม่มี); หัวคอลัมน์ว่างในคอลัมน์ DATE_COLUMN จะถูกเรียกว่า DATE_HEADER
function dateCol_(headers) {
  let i = headers.indexOf(DATE_HEADER);
  if (i < 0 && DATE_COLUMN) {
    let n = 0;
    for (let k = 0; k < DATE_COLUMN.length; k++) n = n * 26 + (DATE_COLUMN.charCodeAt(k) - 64);
    if (n >= 1 && !headers[n - 1]) { i = n - 1; headers[i] = DATE_HEADER; }
  }
  return i;
}

function dateAbove_(data, r, dc) {
  for (let k = r - 1; k >= 1; k--) if (data[k][dc] !== '') return data[k][dc];
  return '';
}

function statusCol_(sh, data) {
  const headers = data[0].map(function (h) { return String(h).trim(); });
  let col = headers.indexOf(STATUS_HEADER);
  if (col < 0) { col = headers.length; sh.getRange(1, col + 1).setValue(STATUS_HEADER); }
  return col;
}

// มีคนส่ง Google Form: แถวครบแล้ว ส่งทันที
function onFormSubmitSend(e) {
  if (e && e.range && (SHEET_GID === null || e.range.getSheet().getSheetId() === SHEET_GID)) sendRows_(e.range.getRow());
}

// ทุก 1 นาที: แถวที่พิมพ์เองจะถูกส่งเมื่อไม่มีการแก้ 1 รอบ และแถวที่ส่งไม่สำเร็จจะลองใหม่
function sendPendingRows() { sendRows_(0); }

function sendRows_(onlyRow) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  try {
    const sh = tab_();
    const data = sh.getDataRange().getDisplayValues();
    if (data.length < 2) return;
    const headers = data[0].map(function (h) { return String(h).trim(); });
    const col = statusCol_(sh, data);
    const dc = dateCol_(headers);
    const cache = CacheService.getScriptCache();
    const first = onlyRow ? Math.max(1, onlyRow - 1) : 1;
    const last = onlyRow ? Math.min(onlyRow, data.length) : data.length;
    for (let r = first; r < last; r++) {
      const status = String(data[r][col] || '');
      if (status.charAt(0) === '#' || status === OLD_MARK) continue;
      const row = {};
      headers.forEach(function (h, i) { if (h && i !== col && data[r][i] !== '') row[h] = data[r][i]; });
      if (!Object.keys(row).length) continue;
      if (dc >= 0 && data[r][dc] === '' && DATE_FILL_REQUIRES.length && DATE_FILL_REQUIRES.every(function (h) {
        const j = headers.indexOf(h);
        return j >= 0 && data[r][j] !== '';
      })) {
        const d = dateAbove_(data, r, dc);
        if (d) row[DATE_HEADER] = d;
      }
      const json = JSON.stringify(row);
      const hash = Utilities.base64EncodeWebSafe(
        Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, json, Utilities.Charset.UTF_8));
      if (!onlyRow) {
        const seen = 'r' + (r + 1);
        if (cache.get(seen) !== hash) { cache.put(seen, hash, 900); continue; }
      }
      const res = UrlFetchApp.fetch(WEBHOOK_URL, {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { Authorization: 'Bearer ' + TOKEN },
        payload: JSON.stringify({ rowKey: sh.getSheetId() + ':' + hash, rowNumber: r + 1, row: row }),
      });
      const code = res.getResponseCode();
      let body = {};
      try { body = JSON.parse(res.getContentText()); } catch (err) {}
      const cell = sh.getRange(r + 1, col + 1);
      if (code === 200 || code === 201) cell.setValue('#' + body.no);
      else cell.setValue('ส่งไม่สำเร็จ: ' + (body.error || ('HTTP ' + code)));
      if (code === 401 || code === 403 || code === 404) break; // รหัสลับผิดหรือแหล่งถูกปิด: ไม่ต้องลองแถวอื่น
    }
  } finally {
    lock.releaseLock();
  }
}
`;
}

/** "DATE, Job Order No." → ['DATE', 'Job Order No.'] */
const splitCols = (t: string) => t.split(',').map((x) => x.trim()).filter(Boolean);

/** "งานจาก Google Sheets" on the team page (task 041) */
export function SheetPanel({ departments, flash, onError }: {
  departments: DepartmentInfo[]; flash: (t: string) => void; onError: (e: string) => void;
}) {
  const [data, setData] = useState<SheetsData | null>(null);
  const [base, setBase] = useState('');
  const [busy, setBusy] = useState(false);
  const [add, setAdd] = useState({ name: '', defaultDepartment: 'CS' as Department, sheetUrl: '' });
  /** secret just made, shown once: { sourceId, token } */
  const [fresh, setFresh] = useState<{ id: string; token: string } | null>(null);

  const load = () => {
    tasksApi.sheets().then((d) => { setData(d); setBase(d.webhookBaseUrl); }).catch((e: Error) => onError(e.message));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, []);

  async function wrap(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try { await fn(); flash(ok); load(); } catch (e) { onError((e as Error).message); } finally { setBusy(false); }
  }

  const deptName = (c: string | null) => departments.find((d) => d.code === c)?.name ?? c ?? '-';
  const srcName = (id: string) => data?.sources.find((s) => s.id === id)?.name ?? '';

  return (
    <section className="space-y-3">
      <h2 className="font-bold text-on-surface flex items-center gap-2"><FileSpreadsheet className="w-4 h-4 text-primary" /> งานจาก Google Sheets</h2>
      <p className="text-xs text-on-surface-variant">
        มีคนเพิ่มแถวในชีต (หรือกรอก Google Form) → สร้างงานในบอร์ด และแจ้งกลุ่ม LINE ของฝ่ายด้านบน · ฝ่ายดูจากคอลัมน์ฝ่ายก่อน ถ้าว่างให้ AI เลือก ถ้า AI ไม่มั่นใจใช้ฝ่ายตั้งต้น
      </p>
      {!data ? <div className="h-32 bg-surface-container rounded-2xl animate-pulse" /> : (
        <>
          <div className="rounded-2xl px-4 py-3 border bg-surface-container-lowest border-surface-container-high/30 flex flex-wrap items-center gap-2">
            <span className="text-xs text-on-surface-variant">ที่อยู่สาธารณะของระบบ (Funnel)</span>
            <input className={`${field} flex-1 min-w-[16rem]`} placeholder="https://….ts.net" value={base} onChange={(e) => setBase(e.target.value)} />
            <Btn kind="primary" disabled={busy || base === data.webhookBaseUrl} onClick={() => wrap(() => tasksApi.saveSheetsSettings(base), 'บันทึกที่อยู่แล้ว')}>บันทึก</Btn>
          </div>

          {data.sources.map((s) => (
            <SourceCard key={s.id} s={s} base={data.webhookBaseUrl} busy={busy} departments={departments}
              token={fresh?.id === s.id ? fresh.token : ''}
              save={(body) => wrap(() => tasksApi.saveSheet(s.id, body), 'บันทึกแหล่งชีตแล้ว')}
              newToken={() => {
                if (!confirm('สร้างรหัสลับใหม่? รหัสเดิมในสคริปต์จะใช้ไม่ได้ทันที ต้องวางรหัสใหม่ในสคริปต์')) return;
                void wrap(async () => { const r = await tasksApi.newSheetToken(s.id); setFresh({ id: s.id, token: r.token }); }, 'สร้างรหัสลับใหม่แล้ว');
              }}
              remove={() => {
                if (!confirm(`ลบแหล่ง "${s.name}"? งานที่สร้างไปแล้วยังอยู่ แต่ชีตนี้จะส่งงานเข้ามาไม่ได้อีก`)) return;
                void wrap(() => tasksApi.deleteSheet(s.id), 'ลบแหล่งชีตแล้ว');
              }} />
          ))}

          <div className="rounded-2xl px-4 py-3 border border-dashed border-surface-container-high flex flex-wrap items-center gap-2">
            <input className={`${field} flex-1 min-w-[12rem]`} placeholder="ชื่อชีต เช่น แจ้งงานหน้าร้าน" value={add.name} maxLength={60}
              onChange={(e) => setAdd({ ...add, name: e.target.value })} />
            <input className={`${field} flex-1 min-w-[16rem]`} placeholder="ลิงก์แท็บที่รับงาน (…/edit#gid=…)" value={add.sheetUrl}
              onChange={(e) => setAdd({ ...add, sheetUrl: e.target.value })} />
            <label className="flex items-center gap-1.5 text-sm">
              <span className="text-xs text-on-surface-variant">ฝ่ายตั้งต้น</span>
              <select className={field} value={add.defaultDepartment} onChange={(e) => setAdd({ ...add, defaultDepartment: e.target.value as Department })}>
                {activeDepartments(departments).map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
              </select>
            </label>
            <Btn kind="primary" disabled={busy || !add.name.trim()} onClick={() => wrap(async () => {
              const r = await tasksApi.addSheet({ name: add.name.trim(), defaultDepartment: add.defaultDepartment, sheetUrl: add.sheetUrl.trim() });
              setFresh({ id: r.source.id, token: r.token });
              setAdd({ name: '', defaultDepartment: add.defaultDepartment, sheetUrl: '' });
            }, 'เพิ่มแหล่งชีตแล้ว')}>เพิ่มชีต</Btn>
          </div>

          {!!data.recent.length && (
            <div className="rounded-2xl border bg-surface-container-lowest border-surface-container-high/30 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-on-surface-variant">
                  <tr className="text-left">
                    <th className="px-3 py-2">เวลา</th><th className="px-3 py-2">ชีต</th><th className="px-3 py-2">งาน</th>
                    <th className="px-3 py-2">ฝ่าย</th><th className="px-3 py-2">แจ้ง LINE</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent.map((r) => (
                    <tr key={r.id} className="border-t border-surface-container-high/30 align-top">
                      <td className="px-3 py-2 whitespace-nowrap text-xs text-on-surface-variant">{when(r.createdAt)}</td>
                      <td className="px-3 py-2 text-xs">{srcName(r.sourceId)}{r.rowNumber ? ` แถว ${r.rowNumber}` : ''}</td>
                      <td className="px-3 py-2">
                        {r.status === 'created' ? <span><b>#{r.taskNo}</b> {r.title}{r.requester ? ` (${r.requester})` : ''}</span>
                          : r.status === 'failed' ? <span className="text-red-600">ไม่สำเร็จ: {r.error}</span>
                            : <span className="text-on-surface-variant">กำลังสร้าง…</span>}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-xs">
                        {r.department ? `${deptName(r.department)} · ${r.departmentFrom ? FROM_LABEL[r.departmentFrom] : ''}` : '-'}
                      </td>
                      <td className="px-3 py-2 text-xs whitespace-nowrap">{r.notifiedAt ? 'แล้ว' : r.status === 'created' ? 'รอส่ง' : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function SourceCard({ s, base, busy, departments, token, save, newToken, remove }: {
  s: SheetSourceInfo; base: string; busy: boolean; departments: DepartmentInfo[]; token: string;
  save: (body: Partial<SheetSourceInfo>) => void; newToken: () => void; remove: () => void;
}) {
  const [v, setV] = useState({ name: s.name, enabled: s.enabled, useAi: s.useAi, lockDepartment: s.lockDepartment, defaultDepartment: s.defaultDepartment, sheetUrl: s.sheetUrl, alertText: s.alertColumns.join(', '), dateHeader: s.dateHeader, dateColumn: s.dateColumn, fillText: s.dateFillRequires.join(', '), columns: { ...s.columns } });
  useEffect(() => {
    setV({ name: s.name, enabled: s.enabled, useAi: s.useAi, lockDepartment: s.lockDepartment, defaultDepartment: s.defaultDepartment, sheetUrl: s.sheetUrl, alertText: s.alertColumns.join(', '), dateHeader: s.dateHeader, dateColumn: s.dateColumn, fillText: s.dateFillRequires.join(', '), columns: { ...s.columns } });
  }, [s]);
  const [copied, setCopied] = useState('');
  const dirty = v.name !== s.name || v.enabled !== s.enabled || v.useAi !== s.useAi || v.lockDepartment !== s.lockDepartment || v.defaultDepartment !== s.defaultDepartment || v.sheetUrl !== s.sheetUrl || splitCols(v.alertText).join('|') !== s.alertColumns.join('|')
    || v.dateHeader !== s.dateHeader || v.dateColumn !== s.dateColumn || splitCols(v.fillText).join('|') !== s.dateFillRequires.join('|')
    || (Object.keys(COLUMN_LABEL) as SheetColumnKey[]).some((k) => v.columns[k] !== s.columns[k]);
  const url = base ? `${base}/webhook/sheets/${s.id}` : '';
  const script = appsScript(url || 'ตั้งที่อยู่สาธารณะด้านบนก่อน', token, s.sheetGid, { header: s.dateHeader, column: s.dateColumn, requires: s.dateFillRequires });
  const listId = `heads-${s.id}`;

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(''), 2000);
    } catch {
      setCopied('คัดลอกอัตโนมัติไม่ได้ — เลือกข้อความแล้วกด Ctrl+C');
    }
  }

  return (
    <div className={`rounded-2xl px-4 py-4 border bg-surface-container-lowest border-surface-container-high/30 space-y-3 ${s.enabled ? '' : 'opacity-70'}`}>
      <div className="flex flex-wrap items-center gap-3">
        <input className={`${field} w-56 font-semibold`} value={v.name} maxLength={60} onChange={(e) => setV({ ...v, name: e.target.value })} aria-label="ชื่อชีต" />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.enabled} onChange={(e) => setV({ ...v, enabled: e.target.checked })} /> รับงาน</label>
        <label className="flex items-center gap-1.5 text-sm">
          <span className="text-xs text-on-surface-variant">{v.lockDepartment ? 'ฝ่ายของแท็บนี้' : 'ฝ่ายตั้งต้น'}</span>
          <select className={field} value={v.defaultDepartment} onChange={(e) => setV({ ...v, defaultDepartment: e.target.value as Department })}>
            {departments.filter((d) => d.isActive !== false || d.code === v.defaultDepartment).map((d) => <option key={d.code} value={d.code}>{d.name}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.lockDepartment} onChange={(e) => setV({ ...v, lockDepartment: e.target.checked })} /> ทุกแถวในแท็บนี้เป็นงานฝ่ายนี้</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.useAi} onChange={(e) => setV({ ...v, useAi: e.target.checked })} /> {v.lockDepartment ? 'ให้ AI เขียนหัวข้อ/เลือกประเภทปัญหา' : 'ให้ AI เลือกฝ่าย/เขียนหัวข้อเมื่อชีตไม่บอก'}</label>
      </div>

      <label className="flex flex-wrap items-center gap-1.5 text-sm">
        <span className="text-xs text-on-surface-variant">แท็บที่รับงาน{s.sheetGid !== null ? ` (gid ${s.sheetGid})` : ' (ทุกแท็บ — ควรใส่)'}</span>
        <input className={`${field} flex-1 min-w-[16rem]`} placeholder="https://docs.google.com/spreadsheets/d/…/edit#gid=…" value={v.sheetUrl}
          onChange={(e) => setV({ ...v, sheetUrl: e.target.value })} />
        {s.sheetUrl && <a className="text-xs text-primary" href={s.sheetUrl} target="_blank" rel="noreferrer">เปิดชีต</a>}
      </label>

      <label className="flex flex-wrap items-center gap-1.5 text-sm">
        <span className="text-xs text-on-surface-variant">คอลัมน์ที่แสดงในข้อความ LINE (คั่นด้วย , ตามลำดับ · ว่าง = หัวข้อ + ผู้แจ้ง)</span>
        <input className={`${field} flex-1 min-w-[16rem]`} placeholder="เช่น DATE, Job Order No., ลูกค้า, รายการ" value={v.alertText}
          onChange={(e) => setV({ ...v, alertText: e.target.value })} />
      </label>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-xs text-on-surface-variant">วันที่: หัวคอลัมน์</span>
        <input className={`${field} w-28`} value={v.dateHeader} onChange={(e) => setV({ ...v, dateHeader: e.target.value })} aria-label="หัวคอลัมน์วันที่" />
        <span className="text-xs text-on-surface-variant">ถ้าหัวว่างใช้คอลัมน์</span>
        <input className={`${field} w-14`} placeholder="A" value={v.dateColumn} maxLength={2} onChange={(e) => setV({ ...v, dateColumn: e.target.value })} aria-label="ตัวอักษรคอลัมน์วันที่" />
        <span className="text-xs text-on-surface-variant">ช่องวันที่ว่างแต่คอลัมน์เหล่านี้ครบ → ใช้วันที่ล่าสุดด้านบน</span>
        <input className={`${field} flex-1 min-w-[14rem]`} placeholder="เช่น Job Order No., ลูกค้า, รายการ" value={v.fillText} onChange={(e) => setV({ ...v, fillText: e.target.value })} aria-label="คอลัมน์ที่ต้องครบ" />
        <span className="w-full text-[11px] text-on-surface-variant">ตั้งค่าวันที่อยู่ในสคริปต์ของชีต — แก้แล้วต้องคัดลอกสคริปต์ไปวางใหม่</span>
      </div>

      <div>
        <p className="text-xs text-on-surface-variant mb-1">
          จับคู่คอลัมน์ (พิมพ์ชื่อหัวคอลัมน์แถวแรกของชีต · ว่างได้ ทุกคอลัมน์จะอยู่ในรายละเอียดงานเสมอ)
          {s.lastHeaders.length ? ` · หัวคอลัมน์ที่ได้รับล่าสุด: ${s.lastHeaders.join(', ')}` : ''}
        </p>
        <datalist id={listId}>{s.lastHeaders.map((h) => <option key={h} value={h} />)}</datalist>
        <div className="grid sm:grid-cols-5 gap-2">
          {(Object.keys(COLUMN_LABEL) as SheetColumnKey[]).map((k) => (
            <label key={k} className="text-xs text-on-surface-variant space-y-1">
              <span>{COLUMN_LABEL[k]}</span>
              <input className={`${field} w-full`} list={listId} value={v.columns[k]}
                onChange={(e) => setV({ ...v, columns: { ...v.columns, [k]: e.target.value } })} />
            </label>
          ))}
        </div>
      </div>

      {token && (
        <div className="rounded-xl bg-amber-500/10 px-3 py-2 text-sm space-y-1">
          <p className="font-semibold">รหัสลับ (แสดงครั้งเดียว — ปิดหน้านี้แล้วจะดูอีกไม่ได้)</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="break-all bg-surface-container px-2 py-1 rounded">{token}</code>
            <Btn onClick={() => copy(token, 'คัดลอกรหัสลับแล้ว')}>คัดลอกรหัสลับ</Btn>
          </div>
          <p className="text-xs text-on-surface-variant">สคริปต์ด้านล่างใส่รหัสนี้ไว้ให้แล้ว คัดลอกไปวางได้เลย</p>
        </div>
      )}

      <details className="text-sm">
        <summary className="cursor-pointer text-xs text-primary">วิธีติดตั้งในชีต + สคริปต์</summary>
        <ol className="list-decimal pl-5 text-xs text-on-surface-variant space-y-0.5 my-2">
          <li>เปิดชีต → เมนู ส่วนขยาย (Extensions) → Apps Script</li>
          <li>ลบโค้ดเดิม วางสคริปต์ด้านล่าง {token ? '' : 'แล้วแทน "วางรหัสลับที่นี่" ด้วยรหัสลับของแหล่งนี้'}</li>
          <li>กดบันทึก → เลือกฟังก์ชัน <b>setup</b> → Run → อนุญาตสิทธิ์ที่ Google ถาม (แถวที่มีอยู่แล้วจะถูกทำเครื่องหมาย &quot;ข้อมูลเดิม&quot; และไม่เข้าเป็นงาน)</li>
          <li>เพิ่มแถวทดสอบ ภายใน 1–2 นาทีคอลัมน์ &quot;เลขงาน&quot; จะขึ้น #เลข และงานขึ้นบอร์ด</li>
        </ol>
        <textarea readOnly className={`${field} w-full h-48 font-mono text-[11px]`} value={script} onFocus={(e) => e.currentTarget.select()} />
      </details>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-on-surface-variant mr-auto">
          รหัสลับ ••••{s.tokenHint} · รับแถวล่าสุด {s.lastReceivedAt ? when(s.lastReceivedAt) : 'ยังไม่เคย'}{copied ? ` — ${copied}` : ''}
        </span>
        <Btn disabled={!url} onClick={() => copy(script, 'คัดลอกสคริปต์แล้ว')}>คัดลอกสคริปต์</Btn>
        <Btn disabled={busy} onClick={newToken}>สร้างรหัสลับใหม่</Btn>
        <Btn kind="danger" disabled={busy} onClick={remove}>ลบ</Btn>
        <Btn kind="primary" disabled={busy || !dirty || !v.name.trim()} onClick={() => { const { alertText, fillText, ...rest } = v; save({ ...rest, alertColumns: splitCols(alertText), dateFillRequires: splitCols(fillText) }); }}>บันทึก</Btn>
      </div>
    </div>
  );
}
