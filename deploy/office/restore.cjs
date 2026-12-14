/**
 * กู้ฐานข้อมูลจากโฟลเดอร์สำรองของ backup.cjs
 *
 *   node restore.cjs <โฟลเดอร์สำรอง> --to <ชื่อฐานข้อมูล>            กู้ลงฐานใหม่/ว่าง (ปลอดภัย ใช้ทดสอบหรือเตรียมสลับ)
 *   node restore.cjs <โฟลเดอร์สำรอง> --to <ชื่อฐาน> --replace          ลบ collection เดิมในฐานนั้นก่อนกู้ (ใช้ตอนเกิดเหตุจริง)
 *
 * ต่อ cluster เดียวกับ MONGODB_URI ใน line-kpi-system/.env · ไม่ยอมเขียนทับฐานที่มีข้อมูลถ้าไม่ใส่ --replace
 * กู้เสร็จจะเทียบจำนวนเอกสารกับ manifest.json ทุก collection
 * ก่อนใช้ --replace กับฐานที่ระบบใช้อยู่: หยุด backend/worker ก่อน (npx pm2 stop backend worker) แล้วค่อยเปิดหลังกู้
 */
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const readline = require('readline');

const root = path.resolve(__dirname, '..', '..');
// repo: <root>/line-kpi-system · server package: CRM_BACKEND_DIR (MONGODB_URI comes from pm2's env)
const sys = process.env.CRM_BACKEND_DIR || path.join(root, 'line-kpi-system');
require(path.join(sys, 'node_modules', 'dotenv')).config({ path: path.join(sys, '.env'), quiet: true });
const { MongoClient } = require(path.join(sys, 'node_modules', 'mongodb'));
const { EJSON } = require(path.join(sys, 'node_modules', 'bson'));

async function main() {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith('--') && a !== args[args.indexOf('--to') + 1]);
  const to = args.includes('--to') ? args[args.indexOf('--to') + 1] : '';
  const replace = args.includes('--replace');
  if (!dir || !to) throw new Error('ใช้: node restore.cjs <โฟลเดอร์สำรอง> --to <ชื่อฐานข้อมูล> [--replace]');
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));

  const client = await MongoClient.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 30_000 });
  try {
    const db = client.db(to);
    const existing = (await db.listCollections().toArray()).map((c) => c.name);
    const clash = Object.keys(manifest.collections).filter((c) => existing.includes(c));
    if (clash.length && !replace) throw new Error(`ฐาน "${to}" มี collection อยู่แล้ว (${clash.join(', ')}) — ใส่ --replace ถ้าตั้งใจเขียนทับ`);
    let bad = 0;
    for (const [col, expected] of Object.entries(manifest.collections)) {
      if (clash.includes(col)) await db.collection(col).drop();
      const rl = readline.createInterface({ input: fs.createReadStream(path.join(dir, `${col}.jsonl.gz`)).pipe(zlib.createGunzip()), crlfDelay: Infinity });
      let batch = [];
      for await (const line of rl) {
        if (!line) continue;
        batch.push(EJSON.parse(line, { relaxed: false }));
        if (batch.length === 500) { await db.collection(col).insertMany(batch, { ordered: false }); batch = []; }
      }
      if (batch.length) await db.collection(col).insertMany(batch, { ordered: false });
      if (!expected) await db.createCollection(col).catch(() => {});
      const idxFile = path.join(dir, `${col}.indexes.json`);
      const indexes = fs.existsSync(idxFile) ? JSON.parse(fs.readFileSync(idxFile, 'utf8')) : [];
      for (const { key, name, v, ns, ...opts } of indexes) await db.collection(col).createIndex(key, { name, ...opts });
      const got = await db.collection(col).countDocuments();
      if (got !== expected) bad++;
      console.log(`${got === expected ? 'OK  ' : 'DIFF'} ${col}: ${got}/${expected} · ${indexes.length} indexes`);
    }
    console.log(bad ? `[restore] เสร็จแต่จำนวนไม่ตรง ${bad} collection` : `[restore] OK → ${to} (${Object.keys(manifest.collections).length} collections, จาก ${manifest.database} ${manifest.finishedAt})`);
    if (bad) process.exitCode = 1;
  } finally {
    await client.close();
  }
}

main().catch((err) => { console.error('[restore] FAILED:', err.message); process.exitCode = 1; });
