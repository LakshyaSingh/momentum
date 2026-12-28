import { FUNNEL, RING_GOAL } from "./bus";

/**
 * Where all 371 blocks (53 weeks of 7 days) sit in each scene.
 *
 * Every layout is a pure function of a block index and the live scene state,
 * so any two scenes can be blended, in either scroll direction, at any point.
 */
export const COUNT = 371;
const WEEKS = 53;
const TODAY = COUNT - 1;

export type Pose = {
  x: number; y: number; z: number;
  /** Euler angles, applied in XYZ order. */
  rx: number; ry: number; rz: number;
  sx: number; sy: number; sz: number;
  /** 0 is an empty block, 1 is fully lit. Below 0 fades into the page. */
  lit: number;
  /** -1 for monochrome, otherwise an index into FUNNEL's colours. */
  hue: number;
  /** How strongly the app screenshot shows on the face. */
  screen: number;
};

export type SceneState = {
  time: number;
  /** Progress through the scene while it is pinned, 0 to 1. */
  local: number;
  ring: number;
  ripple: number;
  chat: number;
  today: number;
  goal: number;
};

export type SceneName = "skyline" | "page" | "ring" | "board" | "funnel" | "app" | "field" | "year" | "goal";

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Stable pseudo-random value per block. */
export function hash(i: number, salt = 0) {
  const s = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Applications per day: slow start, quieter weekends, a strong finish. */
const ACTIVITY = Array.from({ length: COUNT }, (_, i) => {
  const week = Math.floor(i / 7);
  const day = i % 7;
  const pace = 0.35 + 0.65 * (week / WEEKS) + 0.28 * Math.sin(week * 0.42) + 0.14 * Math.sin(week * 1.3);
  const weekend = day > 4 ? 0.28 : 1;
  const n = Math.max(0, pace) * weekend * (0.35 + hash(i, 3) * 1.15) * 6.2;
  return n < 0.9 ? 0 : Math.round(n);
});

/** The app's own calendar buckets, so the shades match the product. */
const shade = (n: number) => (n === 0 ? 0 : n === 1 ? 0.14 : n <= 3 ? 0.3 : n <= 6 ? 0.58 : 0.92);

/* ---------- The job posting: rows of blocks standing in for words ---------- */

/** Word lengths per line. Negative means the word is a field the form needs. */
const LINES: { words: number[]; field?: number[] }[] = [
  { words: [6, 7, 8], field: [0, 0, 0] },
  { words: [6, 8], field: [1, 1] },
  { words: [6, 6, 5], field: [2, -1, -1] },
  { words: [] },
  { words: [4, 7, 3, 6, 3] },
  { words: [7, 4, 8, 4] },
  { words: [3, 6, 5, 8] },
  { words: [8, 3, 4, 7] },
  { words: [5, 9] },
  { words: [] },
  { words: [8, 8], field: [3, 3] },
  { words: [] },
  { words: [6, 5, 7, 4] },
  { words: [4, 8, 3, 7] },
  { words: [9, 4, 6, 4] },
  { words: [5, 3, 8, 6] },
  { words: [7, 6] },
];
const PAGE: { x: number; y: number; w: number; field: number }[] = [];
for (let row = 0; row < LINES.length; row++) {
  let x = 0;
  LINES[row]!.words.forEach((w, k) => {
    for (let c = 0; c < w; c++) PAGE.push({ x: x + c, y: row, w: 1, field: LINES[row]!.field?.[k] ?? -1 });
    x += w + 1;
  });
}
const PAGE_W = 27;
const PAGE_H = LINES.length;

/* ---------- The streak board: a flip-dot display ---------- */

export const BOARD_W = 26;
export const BOARD_H = 14;
const GLYPHS: Record<string, string[]> = {
  "0": ["011110", "111111", "110011", "110011", "110011", "110011", "110011", "110011", "111111", "011110"],
  "1": ["001100", "011100", "111100", "001100", "001100", "001100", "001100", "001100", "111111", "111111"],
  "2": ["011110", "111111", "110011", "000011", "000111", "001110", "011100", "111000", "111111", "111111"],
  "3": ["111110", "111111", "000011", "000011", "011110", "011110", "000011", "000011", "111111", "111110"],
  "4": ["000111", "001111", "011011", "110011", "110011", "111111", "111111", "000011", "000011", "000011"],
  "5": ["111111", "111111", "110000", "110000", "111110", "111111", "000011", "000011", "111111", "111110"],
  "6": ["011110", "111110", "110000", "110000", "111110", "111111", "110011", "110011", "111111", "011110"],
  "7": ["111111", "111111", "000011", "000110", "000110", "001100", "001100", "011000", "011000", "011000"],
  "8": ["011110", "111111", "110011", "110011", "011110", "111111", "110011", "110011", "111111", "011110"],
  "9": ["011110", "111111", "110011", "110011", "111111", "011111", "000011", "000011", "011111", "011110"],
};

/** Days in a row shown at a point in the streak scene. */
export function streakAt(local: number) {
  const t = clamp((local - 0.06) / 0.74);
  return Math.round(1 + 99 * Math.pow(t, 1.9));
}

const boardCache = new Map<number, Uint8Array>();
export function boardFor(value: number) {
  const hit = boardCache.get(value);
  if (hit) return hit;
  const cells = new Uint8Array(COUNT);
  const text = String(value);
  const width = text.length * 6 + (text.length - 1) * 2;
  const x0 = Math.round((BOARD_W - width) / 2);
  [...text].forEach((ch, d) => {
    GLYPHS[ch]!.forEach((line, y) => {
      [...line].forEach((bit, x) => {
        if (bit === "1") cells[(y + 2) * BOARD_W + x0 + d * 8 + x] = 1;
      });
    });
  });
  boardCache.set(value, cells);
  return cells;
}

/* ---------- The app, rebuilt from blocks ---------- */

/** Blocks across and down. Set from the window's shape. */
export const app = { w: 24, h: 15 };
export function setAppShape(portrait: boolean) {
  app.w = portrait ? 13 : 24;
  app.h = portrait ? 28 : 15;
}

/** Which app screen faces forward: whole numbers rest, fractions are mid-flip. */
export function appTurn(i: number, local: number) {
  const col = i % app.w;
  const row = Math.floor(i / app.w);
  const wave = (col / app.w) * 0.72 + (row / app.h) * 0.2 + hash(i, 8) * 0.08;
  let turn = 0;
  for (const start of [0.2, 0.45, 0.7]) {
    turn += smooth(0, 1, (local - start - wave * 0.085) / 0.05);
  }
  return turn;
}

const RING_BANDS = [
  { r: 9.1, n: 113 },
  { r: 10, n: 124 },
  { r: 10.9, n: 134 },
];

const FUNNEL_START = FUNNEL.map((_, k) => FUNNEL.slice(0, k).reduce((s, f) => s + f.count, 0));
export const funnelX = (k: number) => (k - 2) * 6.4;

export function pose(scene: SceneName, i: number, s: SceneState, o: Pose) {
  o.rx = o.ry = o.rz = 0;
  o.hue = -1;
  o.screen = 0;
  o.lit = 0;

  switch (scene) {
    case "skyline":
    case "year": {
      const week = Math.floor(i / 7);
      const day = i % 7;
      const n = ACTIVITY[i]!;
      if (scene === "skyline") {
        // Blocks rise week by week on load, then breathe very slightly.
        const rise = smooth(0, 1, s.time * 0.75 - (week / WEEKS) * 0.9 - hash(i) * 0.25);
        const h = 0.3 + n * 0.62 * rise * (1 + 0.035 * Math.sin(s.time * 0.8 + week * 0.35 + day));
        o.x = week - 26; o.z = day - 3; o.y = h / 2;
        o.sx = o.sz = 0.86; o.sy = h;
        o.lit = i === TODAY ? 0.2 + 0.8 * rise : shade(n) * rise;
      } else {
        const isToday = i === TODAY;
        o.x = week - 26; o.z = day - 3;
        const h = isToday ? 0.5 + s.today * 3.6 : 0.3 + 0.08 * Math.sin(s.time * 0.7 + week * 0.3 + day * 0.6);
        o.y = h / 2;
        o.sx = o.sz = 0.86; o.sy = h;
        o.lit = isToday ? 0.45 + 0.2 * Math.sin(s.time * 2) + 0.5 * s.today : 0;
        if (isToday && s.today > 0.5) o.hue = 4;
      }
      return;
    }

    case "page": {
      const p = PAGE[i];
      if (!p) {
        o.x = (hash(i, 1) - 0.5) * PAGE_W; o.y = -PAGE_H * 0.55; o.z = -2;
        o.sx = o.sy = o.sz = 0.001;
        return;
      }
      o.x = p.x - PAGE_W / 2; o.y = PAGE_H * 0.62 - p.y * 1.24; o.z = 0;
      o.sx = 0.94; o.sy = p.y === 0 ? 0.92 : 0.58; o.sz = 0.34;
      o.lit = p.field >= 0 ? 0.3 : 0.16;
      // The reader passes down the page; the fields it wants light up and lift.
      const readAt = 0.2 + p.y * 0.038 + p.x * 0.0012;
      const beam = Math.exp(-Math.pow((s.local - readAt) * 38, 2));
      o.lit += beam * 0.5;
      if (p.field >= 0) {
        const on = smooth(readAt, readAt + 0.05, s.local);
        o.lit = Math.max(o.lit, on);
        o.z = on * 1.5;
      }
      return;
    }

    case "ring": {
      let k = i;
      let band = 0;
      while (k >= RING_BANDS[band]!.n) k -= RING_BANDS[band++]!.n;
      const { r, n } = RING_BANDS[band]!;
      const f = (k + 0.5) / n;
      const a = Math.PI / 2 - f * Math.PI * 2;
      const fill = s.ring / RING_GOAL;
      const on = smooth(0.012, -0.012, f - fill);
      const wave = s.ripple < 1 ? Math.sin(clamp(s.ripple * 2.2 - f * 1.2) * Math.PI) * (1 - s.ripple) : 0;
      o.x = Math.cos(a) * r; o.y = Math.sin(a) * r;
      o.z = on * 0.5 + wave * 1.8;
      o.rz = a;
      o.sx = 0.82; o.sy = 0.42; o.sz = 0.5 + on * 0.9;
      o.lit = on * 0.95 + wave * 0.3;
      return;
    }

    case "goal": {
      let k = i;
      let band = 0;
      while (k >= RING_BANDS[band]!.n) k -= RING_BANDS[band++]!.n;
      const { r, n } = RING_BANDS[band]!;
      const f = (k + 0.5) / n;
      const a = Math.PI / 2 - f * Math.PI * 2;
      // One arc per application. `goal` is fractional while it changes, so the
      // gaps slide around the ring instead of jumping.
      const part = f * s.goal;
      const seam = Math.min(part - Math.floor(part), Math.ceil(part) - part, Math.abs(s.goal - part)) / s.goal;
      const open = s.goal < 1.02 ? 1 : smooth(0.007, 0.013, seam);
      const wave = s.ripple < 1 ? Math.sin(clamp(s.ripple * 2.2 - f * 1.2) * Math.PI) * (1 - s.ripple) : 0;
      o.x = Math.cos(a) * r; o.y = Math.sin(a) * r;
      o.z = 0.4 + wave * 1.8;
      o.rz = a;
      o.sx = Math.max(0.001, 0.82 * open); o.sy = Math.max(0.001, 0.42 * open); o.sz = Math.max(0.001, 1.3 * open);
      o.lit = 0.9;
      return;
    }

    case "board": {
      const col = i % BOARD_W;
      const row = Math.floor(i / BOARD_W);
      if (row >= BOARD_H) {
        o.x = (col - 3) * 0.5; o.y = -BOARD_H / 2; o.z = -1;
        o.sx = o.sy = o.sz = 0.001;
        return;
      }
      const on = boardFor(streakAt(s.local))[i]!;
      o.x = col - (BOARD_W - 1) / 2; o.y = (BOARD_H - 1) / 2 - row;
      o.z = on * 0.55;
      o.rx = on * Math.PI;
      o.sx = o.sy = 0.88; o.sz = 0.34;
      o.lit = on;
      return;
    }

    case "funnel": {
      let k = FUNNEL.length - 1;
      while (i < FUNNEL_START[k]!) k--;
      const j = i - FUNNEL_START[k]!;
      const layer = Math.floor(j / 8);
      const col = j % 4;
      const depth = Math.floor((j % 8) / 4);
      o.x = funnelX(k) + (col - 1.5) * 1.02; o.y = layer * 0.72 + 0.35; o.z = (depth - 0.5) * 1.02;
      o.sx = o.sz = 0.9; o.sy = 0.6;
      o.lit = 0.4;
      o.hue = k;
      return;
    }

    case "app": {
      const col = i % app.w;
      const row = Math.floor(i / app.w);
      if (row >= app.h) {
        o.x = (col - 5) * 1.5; o.y = 0; o.z = -3;
        o.sx = o.sy = o.sz = 0.001;
        return;
      }
      const turn = appTurn(i, s.local);
      const tilt = Math.sin((turn % 1) * Math.PI);
      o.x = col - (app.w - 1) / 2; o.y = (app.h - 1) / 2 - row;
      o.z = tilt * 1.3;
      o.ry = turn * Math.PI;
      // Nearly touching at rest so the screenshot reads as one surface.
      o.sx = o.sy = 1.002 - tilt * 0.14; o.sz = 0.3;
      o.screen = 1;
      return;
    }

    case "field": {
      const cols = 26;
      const col = i % cols;
      const row = Math.floor(i / cols);
      const wave = Math.sin(col * 0.42 + s.time * 0.55) + Math.cos(row * 0.6 - s.time * 0.42);
      o.x = (col - (cols - 1) / 2) * 1.5; o.z = (row - 7) * 1.5;
      o.y = wave * 0.5;
      o.sx = o.sz = 1.2; o.sy = 0.3;
      o.lit = -0.62 + 0.14 * wave;
      // Blocks near the middle light as the assistant logs applications. On a
      // phone the chat covers them, and only stray corners would show.
      const slot = [9 * cols + 11, 8 * cols + 15].indexOf(i);
      if (slot >= 0 && app.w > app.h) {
        const on = clamp(s.chat - slot);
        o.y += on * 1.4;
        o.lit = Math.max(o.lit, on);
      }
      return;
    }
  }
}
