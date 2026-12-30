import { findSmartSplitPosition } from './segmentSplitMerge';

/** One line of the alignment preview; either side may still be empty. */
export interface AlignRow {
  id: number;
  source: string;
  target: string;
}

export type AlignSide = 'source' | 'target';

export interface AlignUnit {
  text: string;
  /** First sentence of a paragraph, cell or subtitle. */
  startsParagraph: boolean;
}

/** How many source / target sentences a pair may take, with its base cost (-log p). */
const BEADS = [
  { s: 1, t: 1, cost: 0.12 },
  { s: 2, t: 1, cost: 3.1 },
  { s: 1, t: 2, cost: 3.1 },
  { s: 1, t: 0, cost: 4 },
  { s: 0, t: 1, cost: 4 },
] as const;

/** Variance of target characters per source character (Gale & Church). */
const LENGTH_VARIANCE = 6.8;
const SHARED_ANCHOR = -2.5;
const CONFLICTING_ANCHOR = 4;
const ONE_SIDED_ANCHOR = 1;
/** Paragraphs rarely move: joining two is unlikely, starting one on both sides likely. */
const JOINED_PARAGRAPHS = 3;
const SHARED_PARAGRAPH_START = -0.5;
const ONE_SIDED_PARAGRAPH_START = 1;
/** Smallest distance from the diagonal that is searched, in sentences. */
const MIN_BAND = 200;

/** -log of the chance that two texts this long are translations of each other. */
function lengthCost(source: number, target: number, ratio: number): number {
  const mean = (source + target / ratio) / 2;
  if (mean === 0) return 0;
  const delta =
    Math.abs(target - source * ratio) / Math.sqrt(mean * LENGTH_VARIANCE);
  // Two-sided normal tail (Abramowitz & Stegun 26.2.17)
  const k = 1 / (1 + 0.2316419 * delta);
  const density = Math.exp((-delta * delta) / 2) / Math.sqrt(2 * Math.PI);
  const tail =
    density *
    k *
    (0.31938153 +
      k * (-0.356563782 + k * (1.781477937 + k * (-1.821255978 + k * 1.330274429))));
  return Math.min(25, -Math.log(Math.max(2 * tail, 1e-12)));
}

/** Numbers, codes and addresses usually survive translation unchanged. */
function anchorsOf(text: string): string[] {
  const found = text.match(/https?:\/\/\S+|\S+@\S+\.\S+|\d+(?:[.,:/]\d+)*/g) ?? [];
  // 1,250.50 and 1.250,50 are the same number
  return [...new Set(found.map((a) => (/^\d/.test(a) ? a.replace(/\D/g, '') : a)))];
}

function anchorCost(source: string[], target: string[]): number {
  if (source.length === 0 && target.length === 0) return 0;
  if (source.length === 0 || target.length === 0) return ONE_SIDED_ANCHOR;
  const shared = source.filter((a) => target.includes(a)).length;
  return shared > 0 ? SHARED_ANCHOR : CONFLICTING_ANCHOR;
}

/**
 * Pairs the sentences of two texts in order (Gale–Church length model with
 * paragraph and number / address anchors), offline and without a dictionary. A sentence may
 * pair with one or two on the other side, or with none.
 */
export function alignSentences(
  sourceUnits: AlignUnit[],
  targetUnits: AlignUnit[]
): AlignRow[] {
  const source = sourceUnits.map((u) => u.text);
  const target = targetUnits.map((u) => u.text);
  const n = source.length;
  const m = target.length;
  if (n === 0 || m === 0) return toRows(source, target);

  const sourceLen = source.map((s) => s.length);
  const targetLen = target.map((t) => t.length);
  const total = (list: number[]) => list.reduce((sum, len) => sum + len, 0);
  const ratio = Math.min(4, Math.max(0.25, total(targetLen) / Math.max(1, total(sourceLen))));
  const sourceAnchors = source.map(anchorsOf);
  const targetAnchors = target.map(anchorsOf);

  // Only cells near the diagonal: long documents stay linear in memory
  const band = Math.max(MIN_BAND, Math.abs(n - m) + 50, Math.ceil(Math.max(n, m) / 20));
  const width = 2 * band + 1;
  const rowStart = (i: number) => Math.round((i * m) / n) - band;
  const cost = new Float64Array((n + 1) * width).fill(Infinity);
  const step = new Int8Array((n + 1) * width).fill(-1);
  cost[-rowStart(0)] = 0;

  for (let i = 0; i <= n; i++) {
    const start = rowStart(i);
    for (let j = Math.max(0, start); j <= Math.min(m, start + width - 1); j++) {
      const cell = i * width + j - start;
      for (let b = 0; b < BEADS.length; b++) {
        const bead = BEADS[b];
        const pi = i - bead.s;
        const pj = j - bead.t;
        if (pi < 0 || pj < 0) continue;
        const column = pj - rowStart(pi);
        if (column < 0 || column >= width) continue;
        const before = cost[pi * width + column];
        if (before === Infinity) continue;

        let next = before + bead.cost;
        if (bead.s > 0 && bead.t > 0) {
          const sLen = bead.s === 2 ? sourceLen[pi] + sourceLen[pi + 1] : sourceLen[pi];
          const tLen = bead.t === 2 ? targetLen[pj] + targetLen[pj + 1] : targetLen[pj];
          next += lengthCost(sLen, tLen, ratio);
          next += anchorCost(
            bead.s === 2 ? sourceAnchors[pi].concat(sourceAnchors[pi + 1]) : sourceAnchors[pi],
            bead.t === 2 ? targetAnchors[pj].concat(targetAnchors[pj + 1]) : targetAnchors[pj]
          );
        }
        if (bead.s > 0 && bead.t > 0) {
          if (
            (bead.s === 2 && sourceUnits[pi + 1].startsParagraph) ||
            (bead.t === 2 && targetUnits[pj + 1].startsParagraph)
          ) {
            next += JOINED_PARAGRAPHS;
          }
          const sStart = sourceUnits[pi].startsParagraph;
          const tStart = targetUnits[pj].startsParagraph;
          if (sStart && tStart) next += SHARED_PARAGRAPH_START;
          else if (sStart !== tStart) next += ONE_SIDED_PARAGRAPH_START;
        }
        if (next < cost[cell]) {
          cost[cell] = next;
          step[cell] = b;
        }
      }
    }
  }

  const rows: AlignRow[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const bead = BEADS[step[i * width + j - rowStart(i)]];
    rows.push({
      id: 0,
      source: source.slice(i - bead.s, i).join(' '),
      target: target.slice(j - bead.t, j).join(' '),
    });
    i -= bead.s;
    j -= bead.t;
  }
  return renumber(rows.reverse());
}

function renumber(rows: AlignRow[]): AlignRow[] {
  return rows.map((row, i) => ({ ...row, id: i + 1 }));
}

function toRows(source: string[], target: string[]): AlignRow[] {
  return Array.from({ length: Math.max(source.length, target.length) }, (_, i) => ({
    id: i + 1,
    source: source[i] ?? '',
    target: target[i] ?? '',
  }));
}

/** Ready-made pairs (TMX, bilingual XLIFF) as preview rows. */
export function rowsFromPairs(pairs: { source: string; target: string }[]): AlignRow[] {
  return renumber(pairs.map((p) => ({ id: 0, ...p })));
}

export type AlignEdit =
  /** Joins a pair with the one below it. */
  | { type: 'merge'; index: number }
  /** Cuts one side in two; the second half and everything below move down. */
  | { type: 'split'; index: number; side: AlignSide }
  /** Leaves a gap here and moves this side down by one. */
  | { type: 'shift-down'; index: number; side: AlignSide }
  /** Moves this side up by one; text that is in the way is joined. */
  | { type: 'shift-up'; index: number; side: AlignSide }
  | { type: 'remove'; index: number };

const join = (a: string, b: string) => [a, b].filter((t) => t.trim()).join(' ');

/** Where `split` cuts a text, or null if it cannot be cut. */
export function splitPoint(text: string): number | null {
  const at = findSmartSplitPosition(text);
  return text.slice(0, at).trim() && text.slice(at).trim() ? at : null;
}

/** Replaces one column; rows that end up empty at the bottom are dropped. */
function withColumn(rows: AlignRow[], side: AlignSide, column: string[]): AlignRow[] {
  let nextId = rows.reduce((max, r) => Math.max(max, r.id), 0) + 1;
  const result: AlignRow[] = [];
  for (let i = 0; i < Math.max(rows.length, column.length); i++) {
    const row = rows[i] ?? { id: nextId++, source: '', target: '' };
    const text = column[i] ?? '';
    result.push(row[side] === text ? row : { ...row, [side]: text });
  }
  let end = result.length;
  while (end > 0 && !result[end - 1].source && !result[end - 1].target) end--;
  return result.slice(0, end);
}

/** Applies one correction. Returns the same array when it does not apply. */
export function editAlignment(rows: AlignRow[], edit: AlignEdit): AlignRow[] {
  const { index } = edit;
  const row = rows[index];
  if (!row) return rows;

  if (edit.type === 'remove') return rows.filter((_, i) => i !== index);
  if (edit.type === 'merge') {
    const below = rows[index + 1];
    if (!below) return rows;
    const merged = {
      ...row,
      source: join(row.source, below.source),
      target: join(row.target, below.target),
    };
    return [...rows.slice(0, index), merged, ...rows.slice(index + 2)];
  }

  const { side } = edit;
  const column = rows.map((r) => r[side]);
  if (edit.type === 'shift-down') {
    if (!row[side]) return rows;
    column.splice(index, 0, '');
  } else if (edit.type === 'split') {
    const at = splitPoint(row[side]);
    if (at === null) return rows;
    column.splice(index, 1, row[side].slice(0, at).trim(), row[side].slice(at).trim());
  } else if (!row[side]) {
    column.splice(index, 1);
  } else if (index > 0) {
    column.splice(index - 1, 2, join(column[index - 1], row[side]));
  } else {
    return rows;
  }
  return withColumn(rows, side, column);
}

/** Only complete pairs are saved. */
export function isCompletePair(row: AlignRow): boolean {
  return row.source.trim().length > 0 && row.target.trim().length > 0;
}

/** Pairs worth a look: one side missing, other numbers, or a very different length. */
export function needsCheck(row: AlignRow, ratio: number): boolean {
  if (!isCompletePair(row)) return true;
  const cost = anchorCost(anchorsOf(row.source), anchorsOf(row.target));
  return (
    cost === CONFLICTING_ANCHOR ||
    lengthCost(row.source.length, row.target.length, ratio) > 7
  );
}

/** Target characters per source character over the complete pairs. */
export function lengthRatio(rows: AlignRow[]): number {
  let source = 0;
  let target = 0;
  for (const row of rows) {
    if (!isCompletePair(row)) continue;
    source += row.source.length;
    target += row.target.length;
  }
  return source > 0 ? target / source : 1;
}
