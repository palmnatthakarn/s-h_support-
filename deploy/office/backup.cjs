/**
 * สำรองฐานข้อมูล (MongoDB Atlas) ลงดิสก์เครื่องออฟฟิศ — pm2 รันทุกคืน 02:00 (ดู ecosystem.config.cjs, README.md)
 *
 *   node backup.cjs               สำรองตอนนี้ แล้วจบ
 *   node backup.cjs --daily 02:00 ทำงานค้างไว้ (pm2): สำรองทุกวันเวลานั้น (เวลาไทย) · ตอนเริ่ม ถ้าชุดที่สำเร็จล่าสุดเก่ากว่า 20 ชม.
 *                                 (เช่นเครื่องปิดตอนตี 2) สำรองทันทีหนึ่งครั้ง · ตรวจทุกนาที จึงไม่พลาดหลังเครื่องตื่นจาก sleep
 *                                 (ไม่ใช้ cron_restart ของ pm2 — กับแอปที่จบแล้ว pm2 ไม่สั่งให้รันใหม่)
 *
 * ทุกครั้งได้โฟลเดอร์ <BACKUP_DIR>/<YYYY-MM-DD_HHmmss>/ มี
 *   <collection>.jsonl.gz   เอกสารละบรรทัด (Extended JSON แบบ canonical: ObjectId/Date/Binary กลับมาเป็นชนิดเดิม)
 *   <collection>.indexes.json
 *   manifest.json           จำนวนเอกสารต่อ collection + เวลา (ใช้ตรวจตอนกู้)
 * เขียนลงโฟลเดอร์ .partial ก่อน เสร็จครบจึงเปลี่ยนชื่อ — โฟลเดอร์ที่ไม่มี .partial คือชุดที่ครบ
 * เก็บไว้ KEEP_DAYS ชุดล่าสุด (ค่าเริ่ม 30) ที่เก่ากว่านั้นลบทิ้ง
 * สถานะครั้งล่าสุดอยู่ที่ <BACKUP_DIR>/last-backup.json
 *
 * ค่า: MONGODB_URI อ่านจาก line-kpi-system/.env (ไม่พิมพ์ออกจอ) · BACKUP_DIR (ค่าเริ่ม D:\sah-crm-backups) · KEEP_DAYS
 */
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');

const root = path.resolve(__dirname, '..', '..');
// repo: <root>/line-kpi-system · server package: CRM_BACKEND_DIR (MONGODB_URI comes from pm2's env)
const sys = process.env.CRM_BACKEND_DIR || path.join(root, 'line-kpi-system');
require(path.join(sys, 'node_modules', 'dotenv')).config({ path: path.join(sys, '.env'), quiet: true });
const { MongoClient } = require(path.join(sys, 'node_modules', 'mongodb'));
const { EJSON } = require(path.join(sys, 'node_modules', 'bson'));

const BACKUP_DIR = process.env.BACKUP_DIR || 'D:\\sah-crm-backups';
const KEEP = Math.max(1, Number(process.env.KEEP_DAYS) || 30);
const STAMP = /^\d{4}-\d{2}-\d{2}_\d{4}(\d{2})?$/;

function stamp(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}_${p.hour}${p.minute}${p.second}`;
}

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('ไม่พบ MONGODB_URI ใน line-kpi-system/.env');
  const started = new Date();
  const name = stamp(started);
  const final = path.join(BACKUP_DIR, name);
  const work = `${final}.partial`;
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work);

  const client = await MongoClient.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 30_000 });
  const manifest = { database: '', startedAt: started.toISOString(), finishedAt: '', collections: {} };
  try {
    const db = client.db();
    manifest.database = db.databaseName;
    const cols = (await db.listCollections({ type: 'collection' }).toArray()).map((c) => c.name).filter((n) => !n.startsWith('system.')).sort();
    for (const col of cols) {
      let count = 0;
      const cursor = db.collection(col).find({}, { batchSize: 500 });
      async function* lines() {
        for await (const doc of cursor) {
          count++;
          yield EJSON.stringify(doc, { relaxed: false }) + '\n';
        }
      }
      await pipeline(Readable.from(lines()), zlib.createGzip({ level: 9 }), fs.createWriteStream(path.join(work, `${col}.jsonl.gz`)));
      const indexes = (await db.collection(col).indexes()).filter((i) => i.name !== '_id_');
      fs.writeFileSync(path.join(work, `${col}.indexes.json`), JSON.stringify(indexes, null, 1));
      manifest.collections[col] = count;
    }
  } finally {
    await client.close();
  }
  manifest.finishedAt = new Date().toISOString();
  fs.writeFileSync(path.join(work, 'manifest.json'), JSON.stringify(manifest, null, 1));
  fs.renameSync(work, final);

  // keep the newest KEEP complete backups; drop old ones and leftovers of failed runs
  const all = fs.readdirSync(BACKUP_DIR).filter((n) => STAMP.test(n)).sort();
  const removed = all.slice(0, Math.max(0, all.length - KEEP));
  for (const n of removed) fs.rmSync(path.join(BACKUP_DIR, n), { recursive: true, force: true });
  for (const n of fs.readdirSync(BACKUP_DIR).filter((x) => x.endsWith('.partial') && x !== path.basename(work))) {
    fs.rmSync(path.join(BACKUP_DIR, n), { recursive: true, force: true });
  }

  const bytes = fs.readdirSync(final).reduce((s, f) => s + fs.statSync(path.join(final, f)).size, 0);
  const docs = Object.values(manifest.collections).reduce((a, b) => a + b, 0);
  const status = { ok: true, at: manifest.finishedAt, folder: final, collections: Object.keys(manifest.collections).length, documents: docs, bytes, removedOld: removed };
  fs.writeFileSync(path.join(BACKUP_DIR, 'last-backup.json'), JSON.stringify(status, null, 1));
  console.log(`[backup] OK ${final} · ${status.collections} collections · ${docs} documents · ${(bytes / 1024).toFixed(0)} KB · removed ${removed.length} old`);
}

async function runOnce() {
  try {
    await main();
    return true;
  } catch (err) {
    console.error('[backup] FAILED:', err && err.message ? err.message : err);
    try {
      fs.mkdirSync(BACKUP_DIR, { recursive: true });
      // keep the time of the last good backup so a failed run does not hide how old it is
      let lastOkAt = null;
      try { const prev = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, 'last-backup.json'), 'utf8')); lastOkAt = prev.ok ? prev.at : prev.lastOkAt || null; } catch { /* none */ }
      fs.writeFileSync(path.join(BACKUP_DIR, 'last-backup.json'), JSON.stringify({ ok: false, at: new Date().toISOString(), error: String(err && err.message ? err.message : err), lastOkAt }, null, 1));
    } catch { /* ignore */ }
    return false;
  }
}

const BKK_MS = 7 * 3600 * 1000; // Thailand has no daylight saving

/** next time-of-day HH:MM (Bangkok) strictly after `from` */
function nextRunAfter(from, hh, mm) {
  const local = new Date(from.getTime() + BKK_MS);
  let t = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hh, mm) - BKK_MS;
  if (t <= from.getTime()) t += 24 * 3600 * 1000;
  return new Date(t);
}

/** time of the last successful backup, from last-backup.json (null if none) */
function lastOkAt() {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, 'last-backup.json'), 'utf8'));
    const at = s.ok ? s.at : s.lastOkAt;
    return at ? new Date(at) : null;
  } catch { return null; }
}

async function daily(spec) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(spec || '');
  if (!m || +m[1] > 23 || +m[2] > 59) throw new Error(`--daily needs HH:MM, got "${spec}"`);
  const hh = +m[1], mm = +m[2];
  const last = lastOkAt();
  if (!last || Date.now() - last.getTime() > 20 * 3600 * 1000) {
    console.log(`[backup] last good backup ${last ? last.toISOString() : 'none'} — catching up now`);
    await runOnce();
  }
  let next = nextRunAfter(new Date(), hh, mm);
  console.log(`[backup] daily at ${spec} (Bangkok) · next ${next.toISOString()}`);
  let busy = false;
  setInterval(async () => {
    if (busy || Date.now() < next.getTime()) return;
    busy = true;
    try { await runOnce(); } finally {
      next = nextRunAfter(new Date(), hh, mm);
      console.log(`[backup] next ${next.toISOString()}`);
      busy = false;
    }
  }, 60 * 1000);
}

const di = process.argv.indexOf('--daily');
if (require.main !== module) {
  // required for tests: do nothing
} else if (di >= 0) {
  daily(process.argv[di + 1]).catch((err) => { console.error('[backup]', err.message); process.exitCode = 1; });
} else {
  runOnce().then((ok) => { if (!ok) process.exitCode = 1; });
}

module.exports = { nextRunAfter };
