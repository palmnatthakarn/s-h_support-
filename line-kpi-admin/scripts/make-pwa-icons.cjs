// Draws the home-screen icons (bar chart on brand blue) as PNG files in public/pwa-icon/.
// Plain Node, no image library: run `node scripts/make-pwa-icons.cjs` after changing the design.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const BG = [0x28, 0x5a, 0xb9];
const FG = [0xf7, 0xf7, 0xff];
// Bars in a 24×24 box: [x0, y0, x1, y1], corner radius R
const BARS = [[3, 11, 7.5, 21], [9.75, 7, 14.25, 21], [16.5, 3, 21, 21]];
const R = 1.2;

function inRounded(x, y, [x0, y0, x1, y1]) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + R), x1 - R);
  const cy = Math.min(Math.max(y, y0 + R), y1 - R);
  return (x - cx) ** 2 + (y - cy) ** 2 <= R * R;
}

function draw(px, pad) {
  const mark = px * (1 - pad * 2);
  const off = px * pad;
  const SS = 4; // 4×4 samples per pixel for smooth edges
  const raw = Buffer.alloc(px * (px * 3 + 1));
  for (let y = 0; y < px; y++) {
    raw[y * (px * 3 + 1)] = 0; // filter: none
    for (let x = 0; x < px; x++) {
      let hit = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const u = ((x + (sx + 0.5) / SS - off) / mark) * 24;
        const v = ((y + (sy + 0.5) / SS - off) / mark) * 24;
        if (BARS.some((b) => inRounded(u, v, b))) hit++;
      }
      const a = hit / (SS * SS);
      const i = y * (px * 3 + 1) + 1 + x * 3;
      for (let c = 0; c < 3; c++) raw[i + c] = Math.round(BG[c] * (1 - a) + FG[c] * a);
    }
  }
  return png(px, raw);
}

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(px, raw) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(px, 0); ihdr.writeUInt32BE(px, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const out = path.join(__dirname, '..', 'public', 'pwa-icon');
fs.mkdirSync(out, { recursive: true });
// maskable: Android crops to a circle, so the mark stays inside the middle 60%
for (const [name, px, pad] of [['180', 180, 0.2], ['192', 192, 0.2], ['512', 512, 0.2], ['maskable-512', 512, 0.3]]) {
  fs.writeFileSync(path.join(out, `${name}.png`), draw(px, pad));
  console.log('wrote', `${name}.png`);
}
