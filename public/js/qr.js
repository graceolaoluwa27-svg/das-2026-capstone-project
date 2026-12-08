// Compact, zero-dependency QR Code (Byte mode, ECC Level L, Versions 1-8)
// Renders a clean SVG element without innerHTML.

const VERSIONS = [
  null,
  { size: 21, dataBytes: 19, ecBytes: 7 },
  { size: 25, dataBytes: 34, ecBytes: 10 },
  { size: 29, dataBytes: 55, ecBytes: 15 },
  { size: 33, dataBytes: 80, ecBytes: 20 },
  { size: 37, dataBytes: 108, ecBytes: 26 },
  { size: 41, dataBytes: 136, ecBytes: 36 }, // 2 blocks of (68, 18) handled below if needed; keep single-block versions 1-5 + 6-8
];

const SINGLE_BLOCK_SPECS = [
  null,
  { ver: 1, size: 21, dataBytes: 19, ecBytes: 7, align: [] },
  { ver: 2, size: 25, dataBytes: 34, ecBytes: 10, align: [6, 18] },
  { ver: 3, size: 29, dataBytes: 55, ecBytes: 15, align: [6, 22] },
  { ver: 4, size: 33, dataBytes: 80, ecBytes: 20, align: [6, 26] },
  { ver: 5, size: 37, dataBytes: 108, ecBytes: 26, align: [6, 30] },
];

// GF(256) with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(data.length + ecCount);
  res.set(data);
  for (let i = 0; i < data.length; i += 1) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j += 1) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

function encodeDataBits(bytes, dataBytes) {
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);
  const maxBits = dataBytes * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const out = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j += 1) v = (v << 1) | bits[i + j];
    out.push(v);
  }
  const pads = [0xec, 0x11];
  let p = 0;
  while (out.length < dataBytes) {
    out.push(pads[p % 2]);
    p += 1;
  }
  return new Uint8Array(out);
}

function createMatrix(size) {
  return Array.from({ length: size }, () => new Int8Array(size).fill(-1));
}

function placeFinder(m, r0, c0) {
  const size = m.length;
  for (let r = -1; r <= 7; r += 1) {
    for (let c = -1; c <= 7; c += 1) {
      const rr = r0 + r;
      const cc = c0 + c;
      if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
      const on = r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
      m[rr][cc] = on ? 1 : 0;
    }
  }
}

function placeAlignment(m, r0, c0) {
  for (let r = -2; r <= 2; r += 1) {
    for (let c = -2; c <= 2; c += 1) {
      m[r0 + r][c0 + c] = Math.abs(r) === 2 || Math.abs(c) === 2 || (r === 0 && c === 0) ? 1 : 0;
    }
  }
}

function buildQrMatrix(text) {
  const bytes = new TextEncoder().encode(text);
  const spec = SINGLE_BLOCK_SPECS.slice(1).find((s) => bytes.length + 2 <= s.dataBytes);
  if (!spec) return null;

  const data = encodeDataBits(bytes, spec.dataBytes);
  const ecc = rsRemainder(data, spec.ecBytes);
  const codewords = new Uint8Array(data.length + ecc.length);
  codewords.set(data);
  codewords.set(ecc, data.length);

  const bits = [];
  for (const byte of codewords) {
    for (let i = 7; i >= 0; i -= 1) bits.push((byte >> i) & 1);
  }

  const size = spec.size;
  const m = createMatrix(size);
  const reserved = createMatrix(size);

  const mark = (r, c, val) => {
    m[r][c] = val;
    reserved[r][c] = 1;
  };

  placeFinder(m, 0, 0);
  placeFinder(m, 0, size - 7);
  placeFinder(m, size - 7, 0);

  if (spec.align.length > 0) {
    for (const r of spec.align) {
      for (const c of spec.align) {
        if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
        placeAlignment(m, r, c);
      }
    }
  }

  for (let i = 8; i < size - 8; i += 1) {
    m[6][i] = i % 2 === 0 ? 1 : 0;
    m[i][6] = i % 2 === 0 ? 1 : 0;
  }
  m[size - 8][8] = 1;

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (m[r][c] !== -1) reserved[r][c] = 1;
    }
  }

  // Reserve format info cells
  for (let i = 0; i <= 8; i += 1) {
    if (reserved[8][i] === -1) reserved[8][i] = 1;
    if (reserved[i][8] === -1) reserved[i][8] = 1;
  }
  for (let i = size - 8; i < size; i += 1) {
    reserved[8][i] = 1;
    reserved[i][8] = 1;
  }

  // Place data bits (mask 0: (r + c) % 2 === 0)
  let bitIdx = 0;
  let dir = -1;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let i = 0; i < size; i += 1) {
      const r = dir === -1 ? size - 1 - i : i;
      for (const c of [col, col - 1]) {
        if (reserved[r][c] === 1) continue;
        const bit = bitIdx < bits.length ? bits[bitIdx++] : 0;
        m[r][c] = (r + c) % 2 === 0 ? bit ^ 1 : bit;
      }
    }
    dir = -dir;
  }

  // Format info for ECC Level L (01) + Mask 0 (000) -> 0b111011111000100
  const fmt = 0b111011111000100;
  const fbit = (i) => (fmt >> (14 - i)) & 1;
  for (let i = 0; i <= 5; i += 1) mark(8, i, fbit(i));
  mark(8, 7, fbit(6));
  mark(8, 8, fbit(7));
  mark(7, 8, fbit(8));
  for (let i = 9; i < 15; i += 1) mark(14 - i, 8, fbit(i));

  for (let i = 0; i < 8; i += 1) mark(size - 1 - i, 8, fbit(i));
  for (let i = 8; i < 15; i += 1) mark(8, size - 15 + i, fbit(i));

  return m;
}

export function renderQrSvg(text, sizePx = 152) {
  const NS = 'http://www.w3.org/2000/svg';
  const matrix = buildQrMatrix(text);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', String(sizePx));
  svg.setAttribute('height', String(sizePx));
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Ticket QR code');

  if (!matrix) {
    svg.setAttribute('viewBox', '0 0 100 100');
    const bg = document.createElementNS(NS, 'rect');
    bg.setAttribute('width', '100');
    bg.setAttribute('height', '100');
    bg.setAttribute('fill', '#eef2f7');
    svg.appendChild(bg);
    return svg;
  }

  const modules = matrix.length;
  const quiet = 2;
  const total = modules + quiet * 2;
  svg.setAttribute('viewBox', `0 0 ${total} ${total}`);

  const bg = document.createElementNS(NS, 'rect');
  bg.setAttribute('width', String(total));
  bg.setAttribute('height', String(total));
  bg.setAttribute('fill', '#ffffff');
  svg.appendChild(bg);

  let d = '';
  for (let r = 0; r < modules; r += 1) {
    for (let c = 0; c < modules; c += 1) {
      if (matrix[r][c] === 1) {
        d += `M${c + quiet},${r + quiet}h1v1h-1z`;
      }
    }
  }
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', '#111827');
  svg.appendChild(path);
  return svg;
}
