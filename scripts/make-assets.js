// Generates app icon / splash PNGs with zero dependencies (pure Node + zlib).
// Runs in CI before `expo prebuild` so binary assets don't need to be committed.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function writePng(file, size, pixel) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 3);
    row[0] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const [r, g, b] = pixel(x, y, size);
      row[1 + x * 3] = r;
      row[2 + x * 3] = g;
      row[3 + x * 3] = b;
    }
    rows.push(row);
  }
  const idat = zlib.deflateSync(Buffer.concat(rows), { level: 9 });
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(file, png);
}

const BRAND = [158, 27, 50];
const CREAM = [255, 251, 247];
const GOLD = [201, 162, 39];

function iconPixel(x, y, size) {
  const cx = size / 2;
  const cy = size / 2;
  const d = Math.hypot(x - cx, y - cy);
  const r = size * 0.3;
  if (d < r - size * 0.02) {
    // simple "cloche" dome + base line in brand colour on cream circle
    const domeR = size * 0.16;
    const domeCy = cy + size * 0.04;
    const dd = Math.hypot(x - cx, y - domeCy);
    if (y < domeCy && dd < domeR) return BRAND;
    if (Math.abs(y - (domeCy + size * 0.02)) < size * 0.012 && Math.abs(x - cx) < size * 0.2) return BRAND;
    if (Math.hypot(x - cx, y - (domeCy - domeR - size * 0.015)) < size * 0.02) return BRAND;
    return CREAM;
  }
  if (d < r) return GOLD;
  return CREAM;
}

const dir = path.join(__dirname, '..', 'assets');
fs.mkdirSync(dir, { recursive: true });
writePng(path.join(dir, 'icon.png'), 1024, iconPixel);
writePng(path.join(dir, 'adaptive-icon.png'), 1024, iconPixel);
writePng(path.join(dir, 'splash.png'), 1024, iconPixel);
console.log('assets generated');
