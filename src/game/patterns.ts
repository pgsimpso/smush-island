export const PATTERN_SIZE = 32;
export const PATTERN_PIXEL_COUNT = PATTERN_SIZE * PATTERN_SIZE;

/**
 * 16-entry cozy needle-felt & pastel wool palette (index 0 = transparent!).
 */
export const PATTERN_PALETTE: readonly string[] = [
  'transparent', // 0: Transparent
  '#fffaf0',     // 1: Cream Wool
  '#f0dfc2',     // 2: Biscuit Oat
  '#c99663',     // 3: Warm Caramel
  '#7d5336',     // 4: Espresso Bark
  '#302724',     // 5: Charcoal Ink
  '#e06253',     // 6: Berry Red
  '#f49d6e',     // 7: Soft Peach
  '#f5cf60',     // 8: Butter Gold
  '#8fc46a',     // 9: Meadow Sage
  '#4d8f5d',     // 10: Pine Forest
  '#7bc9b8',     // 11: Seafoam Mint
  '#63a9d8',     // 12: Coastal Sky
  '#566ca8',     // 13: Denim Indigo
  '#c797db',     // 14: Lavender Felt
  '#f2a6c2'      // 15: Sakura Blush
] as const;

export interface CustomPattern {
  id: string;
  name: string;
  /** Length = 1024 (32×32), each value 0..15 indexing `PATTERN_PALETTE` */
  pixels: number[];
  updatedAt: number;
}

export interface PatternLibraryState {
  patterns: CustomPattern[];
  sweaterPatternId: string | null;
  easelPatternId: string | null;
}

function makeStarterPixels(draw: (x: number, y: number) => number): number[] {
  const out = new Array<number>(PATTERN_PIXEL_COUNT).fill(0);
  for (let y = 0; y < PATTERN_SIZE; y++) {
    for (let x = 0; x < PATTERN_SIZE; x++) {
      out[y * PATTERN_SIZE + x] = Math.max(0, Math.min(15, draw(x, y)));
    }
  }
  return out;
}

export function createDefaultPatternLibrary(): PatternLibraryState {
  // 1. Cozy Paw Cobble Path
  const pawCobble = makeStarterPixels((x, y) => {
    const border = x <= 1 || y <= 1 || x >= 30 || y >= 30;
    if (border) return 2;
    const dx = x - 15.5, dy = y - 18;
    const mainPad = dx * dx * 0.8 + dy * dy < 32;
    const toe1 = Math.hypot(x - 9.5, y - 10.5) < 3.1;
    const toe2 = Math.hypot(x - 13.8, y - 8.2) < 3.0;
    const toe3 = Math.hypot(x - 18.2, y - 8.2) < 3.0;
    const toe4 = Math.hypot(x - 22.5, y - 10.5) < 3.1;
    if (mainPad || toe1 || toe2 || toe3 || toe4) return 3;
    return (x + y) % 5 === 0 ? 2 : 1;
  });

  // 2. Festive Holiday Fair-Isle Sweater Knit
  const holidayKnit = makeStarterPixels((x, y) => {
    if (y >= 4 && y <= 6) return (x % 4 < 2) ? 1 : 8;
    if (y >= 11 && y <= 20) {
      const lx = x % 8, ly = y - 11;
      const dist = Math.abs(lx - 3.5) + Math.abs(ly - 4.5);
      if (dist <= 2.2) return 1;
      if (dist <= 3.6) return 10;
    }
    if (y >= 25 && y <= 27) return (x % 4 < 2) ? 8 : 1;
    return 6;
  });

  // 3. Sakura Blossom Stepping Tile
  const sakuraTile = makeStarterPixels((x, y) => {
    const cx = x - 15.5, cy = y - 15.5;
    const r = Math.hypot(cx, cy);
    if (r < 3.2) return 8;
    const ang = Math.atan2(cy, cx);
    const petalR = 8.5 + Math.cos(ang * 5) * 3.8;
    if (r < petalR) return 15;
    return (x === 0 || y === 0 || x === 31 || y === 31) ? 9 : 1;
  });

  return {
    patterns: [
      { id: 'pat_paw_cobble', name: 'Paw Cobble', pixels: pawCobble, updatedAt: 1 },
      { id: 'pat_holiday_knit', name: 'Holiday Knit', pixels: holidayKnit, updatedAt: 1 },
      { id: 'pat_sakura_tile', name: 'Sakura Blossom', pixels: sakuraTile, updatedAt: 1 }
    ],
    sweaterPatternId: null,
    easelPatternId: 'pat_sakura_tile'
  };
}

export function paintPatternPixel(pixels: number[], x: number, y: number, colorIdx: number): number[] {
  if (x < 0 || x >= PATTERN_SIZE || y < 0 || y >= PATTERN_SIZE) return pixels;
  const clamped = Math.max(0, Math.min(PATTERN_PALETTE.length - 1, Math.floor(colorIdx)));
  const idx = y * PATTERN_SIZE + x;
  if (pixels[idx] === clamped) return pixels;
  const next = pixels.slice();
  next[idx] = clamped;
  return next;
}

export function floodFillPattern(pixels: number[], startX: number, startY: number, colorIdx: number): number[] {
  if (startX < 0 || startX >= PATTERN_SIZE || startY < 0 || startY >= PATTERN_SIZE) return pixels;
  const target = pixels[startY * PATTERN_SIZE + startX];
  const fill = Math.max(0, Math.min(PATTERN_PALETTE.length - 1, Math.floor(colorIdx)));
  if (target === fill) return pixels;
  const next = pixels.slice();
  const stack: Array<[number, number]> = [[startX, startY]];
  while (stack.length > 0) {
    const [cx, cy] = stack.pop()!;
    const idx = cy * PATTERN_SIZE + cx;
    if (next[idx] !== target) continue;
    next[idx] = fill;
    if (cx > 0) stack.push([cx - 1, cy]);
    if (cx < PATTERN_SIZE - 1) stack.push([cx + 1, cy]);
    if (cy > 0) stack.push([cx, cy - 1]);
    if (cy < PATTERN_SIZE - 1) stack.push([cx, cy + 1]);
  }
  return next;
}

export function mirrorPatternHorizontal(pixels: number[]): number[] {
  const next = new Array<number>(PATTERN_PIXEL_COUNT);
  for (let y = 0; y < PATTERN_SIZE; y++) {
    for (let x = 0; x < PATTERN_SIZE; x++) {
      next[y * PATTERN_SIZE + x] = pixels[y * PATTERN_SIZE + (PATTERN_SIZE - 1 - x)];
    }
  }
  return next;
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function bytesToBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const tri = (a << 16) | (b << 8) | c;
    out += B64_CHARS[(tri >> 18) & 63];
    out += B64_CHARS[(tri >> 12) & 63];
    if (i + 1 < bytes.length) out += B64_CHARS[(tri >> 6) & 63];
    if (i + 2 < bytes.length) out += B64_CHARS[tri & 63];
  }
  return out;
}

function base64UrlToBytes(str: string): Uint8Array | null {
  const clean = str.trim();
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = B64_CHARS.indexOf(clean[i]);
    const c1 = i + 1 < clean.length ? B64_CHARS.indexOf(clean[i + 1]) : -1;
    const c2 = i + 2 < clean.length ? B64_CHARS.indexOf(clean[i + 2]) : -1;
    const c3 = i + 3 < clean.length ? B64_CHARS.indexOf(clean[i + 3]) : -1;
    if (c0 < 0 || c1 < 0) return null;
    out.push(((c0 << 2) | (c1 >> 4)) & 255);
    if (c2 >= 0) out.push((((c1 & 15) << 4) | (c2 >> 2)) & 255);
    if (c3 >= 0) out.push((((c2 & 3) << 6) | c3) & 255);
  }
  return new Uint8Array(out);
}

/**
 * Compact RLE + URL-safe Base64 share code (`SMUSH-PAT-<name>-<rleB64>`) — zero DOM/Buffer dependencies!
 */
export function encodePatternShareCode(pattern: Pick<CustomPattern, 'name' | 'pixels'>): string {
  const rle: number[] = [];
  let i = 0;
  while (i < PATTERN_PIXEL_COUNT) {
    const col = Math.max(0, Math.min(15, pattern.pixels[i] ?? 0));
    let run = 1;
    while (i + run < PATTERN_PIXEL_COUNT && run < 16 && (pattern.pixels[i + run] ?? 0) === col) {
      run++;
    }
    // Pack into 1 byte: high nibble = (run - 1) in 0..15, low nibble = color in 0..15
    rle.push(((run - 1) << 4) | col);
    i += run;
  }
  const safeName = (pattern.name || 'Pattern').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 14) || 'Pattern';
  return `SMUSH-PAT-${safeName}-${bytesToBase64Url(new Uint8Array(rle))}`;
}

export function decodePatternShareCode(code: string, fallbackId = `pat_imp_${Date.now()}`): CustomPattern | null {
  const trimmed = code.trim();
  if (!trimmed.startsWith('SMUSH-PAT-')) return null;
  const rest = trimmed.slice('SMUSH-PAT-'.length);
  const sep = rest.indexOf('-');
  if (sep < 1) return null;
  const name = rest.slice(0, sep).slice(0, 20) || 'Imported';
  const b64 = rest.slice(sep + 1);
  const bytes = base64UrlToBytes(b64);
  if (!bytes || bytes.length === 0) return null;

  const pixels: number[] = [];
  for (let i = 0; i < bytes.length && pixels.length < PATTERN_PIXEL_COUNT; i++) {
    const run = ((bytes[i] >> 4) & 15) + 1;
    const col = bytes[i] & 15;
    for (let r = 0; r < run && pixels.length < PATTERN_PIXEL_COUNT; r++) {
      pixels.push(col);
    }
  }
  if (pixels.length !== PATTERN_PIXEL_COUNT) return null;
  return { id: fallbackId, name, pixels, updatedAt: Date.now() };
}

export function sanitizePatternLibrary(raw: unknown): PatternLibraryState {
  const def = createDefaultPatternLibrary();
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as Record<string, unknown>;
  if (Array.isArray(r.patterns) && r.patterns.length > 0) {
    const valid: CustomPattern[] = [];
    for (const p of r.patterns) {
      if (!p || typeof p !== 'object') continue;
      const obj = p as Record<string, unknown>;
      if (typeof obj.id !== 'string' || !Array.isArray(obj.pixels) || obj.pixels.length !== PATTERN_PIXEL_COUNT) continue;
      valid.push({
        id: obj.id.slice(0, 48),
        name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.slice(0, 24) : 'Custom Stitch',
        pixels: obj.pixels.map((c) => (typeof c === 'number' && Number.isFinite(c) ? Math.max(0, Math.min(15, Math.floor(c))) : 0)),
        updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now()
      });
    }
    if (valid.length > 0) def.patterns = valid;
  }
  if (typeof r.sweaterPatternId === 'string' && def.patterns.some((p) => p.id === r.sweaterPatternId)) {
    def.sweaterPatternId = r.sweaterPatternId;
  }
  if (typeof r.easelPatternId === 'string' && def.patterns.some((p) => p.id === r.easelPatternId)) {
    def.easelPatternId = r.easelPatternId;
  }
  return def;
}
