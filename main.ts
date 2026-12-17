import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const W = 1024;
const H = 1024;
const SS = 2;
const RW = W * SS;
const RH = H * SS;
const buf = new Uint8Array(RW * RH * 3);

type RGB = [number, number, number];

function hex(s: string): RGB {
  const n = parseInt(s.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function blend(px: number, py: number, c: RGB, a: number) {
  if (px < 0 || py < 0 || px >= RW || py >= RH) return;
  const i = (py * RW + px) * 3;
  if (a >= 1) {
    buf[i] = c[0];
    buf[i + 1] = c[1];
    buf[i + 2] = c[2];
  } else {
    const ia = 1 - a;
    buf[i] = Math.round(buf[i] * ia + c[0] * a);
    buf[i + 1] = Math.round(buf[i + 1] * ia + c[1] * a);
    buf[i + 2] = Math.round(buf[i + 2] * ia + c[2] * a);
  }
}

function fillRect(x: number, y: number, w: number, h: number, color: string, alpha = 1) {
  const c = hex(color);
  const x0 = Math.max(0, Math.floor(x * SS));
  const y0 = Math.max(0, Math.floor(y * SS));
  const x1 = Math.min(RW, Math.ceil((x + w) * SS));
  const y1 = Math.min(RH, Math.ceil((y + h) * SS));
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) blend(px, py, c, alpha);
  }
}

function fillEllipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: string,
  rot = 0,
  alpha = 1,
) {
  const c = hex(color);
  const rad = (rot * Math.PI) / 180;
  const co = Math.cos(rad);
  const si = Math.sin(rad);
  const ex = Math.sqrt(rx * rx * co * co + ry * ry * si * si);
  const ey = Math.sqrt(rx * rx * si * si + ry * ry * co * co);
  const x0 = Math.max(0, Math.floor((cx - ex) * SS));
  const y0 = Math.max(0, Math.floor((cy - ey) * SS));
  const x1 = Math.min(RW, Math.ceil((cx + ex) * SS));
  const y1 = Math.min(RH, Math.ceil((cy + ey) * SS));
  const rrx = rx * rx;
  const rry = ry * ry;
  for (let py = y0; py < y1; py++) {
    const y = (py + 0.5) / SS - cy;
    for (let px = x0; px < x1; px++) {
      const x = (px + 0.5) / SS - cx;
      const lx = x * co + y * si;
      const ly = -x * si + y * co;
      if ((lx * lx) / rrx + (ly * ly) / rry <= 1) blend(px, py, c, alpha);
    }
  }
}

function fillRoundedRect(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  color: string,
  alpha = 1,
) {
  const c = hex(color);
  const x0 = Math.max(0, Math.floor(x * SS));
  const y0 = Math.max(0, Math.floor(y * SS));
  const x1 = Math.min(RW, Math.ceil((x + w) * SS));
  const y1 = Math.min(RH, Math.ceil((y + h) * SS));
  const rr = r * r;
  for (let py = y0; py < y1; py++) {
    const yy = (py + 0.5) / SS;
    if (yy < y || yy > y + h) continue;
    const dy = Math.max(y + r - yy, 0, yy - (y + h - r));
    for (let px = x0; px < x1; px++) {
      const xx = (px + 0.5) / SS;
      if (xx < x || xx > x + w) continue;
      const dx = Math.max(x + r - xx, 0, xx - (x + w - r));
      if (dx * dx + dy * dy <= rr) blend(px, py, c, alpha);
    }
  }
}

function fillPoly(points: [number, number][], color: string, alpha = 1) {
  const c = hex(color);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const x0 = Math.max(0, Math.floor(minX * SS));
  const y0 = Math.max(0, Math.floor(minY * SS));
  const x1 = Math.min(RW, Math.ceil(maxX * SS));
  const y1 = Math.min(RH, Math.ceil(maxY * SS));
  for (let py = y0; py < y1; py++) {
    const yy = (py + 0.5) / SS;
    for (let px = x0; px < x1; px++) {
      const xx = (px + 0.5) / SS;
      let inside = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const xi = points[i][0], yi = points[i][1];
        const xj = points[j][0], yj = points[j][1];
        if (yi > yy !== yj > yy && xx < ((xj - xi) * (yy - yi)) / (yj - yi) + xi) {
          inside = !inside;
        }
      }
      if (inside) blend(px, py, c, alpha);
    }
  }
}

function capsule(x1: number, y1: number, x2: number, y2: number, width: number, color: string, alpha = 1) {
  const c = hex(color);
  const r = width / 2;
  const minX = Math.max(0, Math.floor((Math.min(x1, x2) - r) * SS));
  const maxX = Math.min(RW, Math.ceil((Math.max(x1, x2) + r) * SS));
  const minY = Math.max(0, Math.floor((Math.min(y1, y2) - r) * SS));
  const maxY = Math.min(RH, Math.ceil((Math.max(y1, y2) + r) * SS));
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy || 1;
  const rr = r * r;
  for (let py = minY; py < maxY; py++) {
    const y = (py + 0.5) / SS;
    for (let px = minX; px < maxX; px++) {
      const x = (px + 0.5) / SS;
      let t = ((x - x1) * dx + (y - y1) * dy) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = x - (x1 + dx * t);
      const qy = y - (y1 + dy * t);
      if (qx * qx + qy * qy <= rr) blend(px, py, c, alpha);
    }
  }
}

function arc(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  a0: number,
  a1: number,
  width: number,
  color: string,
) {
  const steps = Math.max(8, Math.ceil(Math.abs(a1 - a0) / 6));
  let prevX = cx + rx * Math.cos((a0 * Math.PI) / 180);
  let prevY = cy + ry * Math.sin((a0 * Math.PI) / 180);
  for (let i = 1; i <= steps; i++) {
    const a = ((a0 + ((a1 - a0) * i) / steps) * Math.PI) / 180;
    const x = cx + rx * Math.cos(a);
    const y = cy + ry * Math.sin(a);
    capsule(prevX, prevY, x, y, width, color);
    prevX = x;
    prevY = y;
  }
}

function star(cx: number, cy: number, outer: number, inner: number, points: number, rot: number, color: string) {
  const pts: [number, number][] = [];
  for (let i = 0; i < points * 2; i++) {
    const a = ((rot + (i * 180) / points) * Math.PI) / 180;
    const r = i % 2 === 0 ? outer : inner;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  fillPoly(pts, color);
}

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c ^= data[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function writePng(path: string) {
  const out = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const i = ((y * SS + sy) * RW + (x * SS + sx)) * 3;
          r += buf[i];
          g += buf[i + 1];
          b += buf[i + 2];
        }
      }
      const n = SS * SS;
      const o = (y * W + x) * 3;
      out[o] = Math.round(r / n);
      out[o + 1] = Math.round(g / n);
      out[o + 2] = Math.round(b / n);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    out.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
  }
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', new Uint8Array(0)),
  ]);
  writeFileSync(path, png);
  return png.length;
}

// --- scene ---
fillRect(0, 0, W, H, '#242144');
fillRect(0, 845, W, 11, '#35305c');
fillRect(0, 856, W, 168, '#17152e');
fillEllipse(250, 838, 190, 34, '#0d0b20', 0, 0.55);

// bed, pillow and blanket
fillRoundedRect(455, 720, 620, 240, 55, '#3f2648');
fillRoundedRect(595, 405, 450, 260, 85, '#ffe8c2');
fillEllipse(815, 862, 360, 200, '#1e595c');
fillEllipse(812, 852, 346, 184, '#2f7f7c');

// cat ears
fillPoly([[648, 420], [642, 282], [768, 356]], '#f28c28');
fillPoly([[892, 352], [980, 292], [1000, 442]], '#f28c28');
fillPoly([[675, 392], [670, 322], [735, 362]], '#ff9e8a');
fillPoly([[914, 372], [958, 336], [968, 412]], '#ff9e8a');

// cat head
fillEllipse(792, 515, 192, 168, '#f28c28', -5);
fillEllipse(685, 555, 42, 25, '#ff9f6e', -5, 0.55);
fillEllipse(900, 545, 42, 25, '#ff9f6e', -5, 0.55);

// closed sleepy eyes
arc(725, 512, 38, 22, 15, 165, 11, '#5c2c0d');
arc(860, 505, 38, 22, 15, 165, 11, '#5c2c0d');
// nose and mouth
fillPoly([[779, 552], [803, 552], [791, 572]], '#d95f6b');
arc(779, 584, 16, 12, 15, 165, 6, '#5c2c0d');
arc(803, 581, 16, 12, 15, 165, 6, '#5c2c0d');
// whiskers
capsule(655, 560, 585, 548, 5, '#6b3510');
capsule(652, 582, 585, 592, 5, '#6b3510');
capsule(925, 552, 1000, 538, 5, '#6b3510');
capsule(928, 575, 1000, 583, 5, '#6b3510');

// sleep bubbles
function sleepBubble(cx: number, cy: number, r: number, alpha: number, ring: number) {
  fillEllipse(cx, cy, r, r, '#cfefff', 0, alpha);
  if (ring > 0) arc(cx, cy, r, r, 0, 360, ring, '#cfefff');
}
sleepBubble(838, 512, 9, 0.6, 0);
sleepBubble(884, 458, 19, 0.45, 4);
sleepBubble(942, 382, 38, 0.38, 5);

// clock ringing burst
star(250, 640, 205, 162, 16, 9, '#302a5c');
fillEllipse(250, 640, 168, 168, '#2e2860');

// motion lines
capsule(38, 565, 88, 560, 9, '#4d4587');
capsule(24, 630, 82, 628, 9, '#4d4587');
capsule(40, 700, 94, 688, 9, '#4d4587');

// clock transform
const PIVX = 250, PIVY = 640, LEAN = 12;
const lr = (LEAN * Math.PI) / 180;
const lc = Math.cos(lr), ls = Math.sin(lr);
function cp(dx: number, dy: number): [number, number] {
  return [PIVX + dx * lc - dy * ls, PIVY + dx * ls + dy * lc];
}

// legs
const leg1 = cp(-62, 118);
const leg2 = cp(55, 122);
capsule(leg1[0], leg1[1], 162, 812, 24, '#3b2333');
capsule(leg2[0], leg2[1], 292, 800, 24, '#3b2333');
fillEllipse(150, 826, 46, 21, '#5b2330', -8);
fillEllipse(307, 808, 46, 21, '#5b2330', -34);
// far arm waving
const armL0 = cp(-118, 35);
capsule(armL0[0], armL0[1], 88, 604, 24, '#c43740');
capsule(88, 604, 62, 556, 22, '#c43740');
fillEllipse(58, 538, 30, 30, '#fff3d6');
arc(40, 505, 38, 38, 200, 320, 8, '#ffd76a');
arc(30, 478, 58, 58, 200, 320, 8, '#ffd76a');

// bells and hammer (behind body)
const bellL = cp(-88, -142);
const bellR = cp(88, -142);
fillEllipse(bellL[0], bellL[1], 58, 58, '#f2b441');
fillEllipse(bellR[0], bellR[1], 58, 58, '#f2b441');
fillEllipse(bellL[0] - 10, bellL[1] - 16, 28, 14, '#ffd66b', LEAN);
fillEllipse(bellR[0] - 10, bellR[1] - 16, 28, 14, '#ffd66b', LEAN);
const ham0 = cp(0, -140);
const ham1 = cp(0, -198);
capsule(ham0[0], ham0[1], ham1[0], ham1[1], 14, '#c9ccd8');
fillEllipse(ham1[0], ham1[1], 25, 25, '#dfe2ec');
// ring arcs
arc(bellL[0] - 10, bellL[1], 82, 82, 155, 255, 11, '#ffd76a');
arc(bellL[0] - 10, bellL[1], 112, 112, 165, 245, 9, '#ffd76a');
arc(bellR[0] + 10, bellR[1], 82, 82, -75, 25, 11, '#ffd76a');
arc(bellR[0] + 10, bellR[1], 112, 112, -65, 15, 9, '#ffd76a');

// clock body
fillEllipse(250, 640, 150, 150, '#b9343d');
fillEllipse(250, 640, 138, 138, '#e5484d');
fillEllipse(250, 640, 113, 113, '#f6d5a0');
fillEllipse(250, 640, 102, 102, '#fff3d6');

// clock face
const eL = cp(-40, -18);
const eR = cp(40, -18);
fillEllipse(eL[0], eL[1], 31, 35, '#ffffff', LEAN);
fillEllipse(eR[0], eR[1], 31, 35, '#ffffff', LEAN);
const pL = cp(-32, -15);
const pR = cp(48, -15);
fillEllipse(pL[0], pL[1], 13, 14, '#2b1720');
fillEllipse(pR[0], pR[1], 13, 14, '#2b1720');
const bL0 = cp(-80, -64), bL1 = cp(-14, -42);
const bR0 = cp(14, -42), bR1 = cp(80, -64);
capsule(bL0[0], bL0[1], bL1[0], bL1[1], 13, '#5e1f29');
capsule(bR0[0], bR0[1], bR1[0], bR1[1], 13, '#5e1f29');
const mouth = cp(0, 44);
fillEllipse(mouth[0], mouth[1], 39, 31, '#441623', LEAN);
const tongue = cp(4, 57);
fillEllipse(tongue[0], tongue[1], 21, 12, '#ff7f7f', LEAN);

// sweat drops
fillEllipse(370, 465, 11, 20, '#9fdcff', -28);
fillEllipse(404, 520, 9, 16, '#9fdcff', -28);
fillEllipse(118, 470, 9, 16, '#9fdcff', 24);

// reaching arm and glove pushing the cat
const armR0 = cp(118, 38);
capsule(armR0[0], armR0[1], 458, 650, 27, '#e5484d');
capsule(458, 650, 560, 578, 24, '#e5484d');
fillEllipse(580, 562, 31, 31, '#fff3d6');
arc(604, 560, 40, 40, -55, 55, 7, '#ffd76a');

// output
mkdirSync('/output', { recursive: true });
const bytes = writePng('/output/entry.png');
const text = [
  "World's Worst Alarm Clock: Wake the Cat",
  '',
  'A caption-free 1024x1024 PNG is written to /output/entry.png.',
  'A frantic red alarm clock, bells ringing and face shouting, leans in and shoves a sleeping orange cat while the cat stays sunk in a pillow under a teal blanket, with a snot bubble still growing.',
  '',
].join('\n');
writeFileSync('/output/entry.txt', text);
console.log(`entry.png ${bytes} bytes, entry.txt ${Buffer.byteLength(text)} bytes`);
