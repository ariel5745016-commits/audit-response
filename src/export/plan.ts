import { borderBelow, contentEnd, regionImages } from '../pdf/layout';
import type { PageLayout, Rect, Region } from '../pdf/types';

export const PAD = 8;
const GAP = 6;
const MARGIN = 36;
const MIN_BESIDE_W = 230;
const MIN_PHOTO_H = 80;
const MAX_PHOTO_H = 165;

export interface Box { w: number; h: number; photos: Rect[] }

/** Fit photos (given as width/height ratios) right-to-left in one row. */
function fitRow(ratios: number[], innerW: number, maxH: number) {
  const gaps = GAP * (ratios.length - 1);
  const sum = ratios.reduce((a, b) => a + b, 0);
  return Math.min(maxH, (innerW - gaps) / sum);
}

function placeRow(ratios: number[], w: number, y: number, h: number): Rect[] {
  let right = w - PAD;
  return ratios.map((a) => {
    const r = { x: right - a * h, y, w: a * h, h };
    right = r.x - GAP;
    return r;
  });
}

/** Answer box that must fit a fixed free area; null when it would be too cramped. */
export function boxInArea(w: number, maxH: number, headH: number, ratios: number[]): Box | null {
  const textH = headH + 2 * PAD;
  if (!ratios.length) return textH <= maxH ? { w, h: textH, photos: [] } : null;
  const h = fitRow(ratios, w - 2 * PAD, Math.min(MAX_PHOTO_H, maxH - textH - GAP));
  if (h < MIN_PHOTO_H) return null;
  return { w, h: textH + GAP + h, photos: placeRow(ratios, w, PAD + headH + GAP, h) };
}

/** Full-width answer box, photos in rows of up to three, never taller than maxH. */
export function boxBelow(w: number, headH: number, ratios: number[], maxH: number): Box {
  const rows: number[][] = [];
  for (let i = 0; i < ratios.length; i += 3) rows.push(ratios.slice(i, i + 3));
  const room = (maxH - headH - 2 * PAD) / Math.max(1, rows.length) - GAP;
  const photos: Rect[] = [];
  let y = PAD + headH;
  for (const row of rows) {
    const h = Math.max(20, fitRow(row, w - 2 * PAD, Math.min(MAX_PHOTO_H, room)));
    photos.push(...placeRow(row, w, y + GAP, h));
    y += GAP + h;
  }
  return { w, h: y + PAD, photos };
}

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The visible outline of a shape: an answer may lie inside a frame but never across its border. */
const outline = (s: Rect): Rect[] =>
  s.w <= 3 || s.h <= 3
    ? [{ x: s.x, y: s.y, w: Math.max(s.w, 0.5), h: Math.max(s.h, 0.5) }]
    : [
        { x: s.x, y: s.y, w: s.w, h: 0.5 },
        { x: s.x, y: s.y + s.h, w: s.w, h: 0.5 },
        { x: s.x, y: s.y, w: 0.5, h: s.h },
        { x: s.x + s.w, y: s.y, w: 0.5, h: s.h },
      ];

/** Empty areas next to the finding's original photos, widest first. */
export function freeAreas(pages: PageLayout[], region: Region, taken: Map<number, Rect[]>): (Rect & { page: number })[] {
  const out: (Rect & { page: number })[] = [];
  for (const im of regionImages(pages, region)) {
    const p = pages[im.page - 1];
    if (!p.editable) continue;
    const bottomLimit = im.page === region.end.page ? Math.min(region.end.y, p.footerTop) : p.footerTop;
    const obstacles: Rect[] = [
      ...p.items.filter((i) => i.str.trim()).map((i) => ({ x: i.x, y: i.y - 10, w: i.w, h: 14 })),
      ...p.images,
      ...p.shapes.flatMap(outline),
      ...(taken.get(im.page) ?? []),
    ];
    for (const [x0, x1] of [[MARGIN, im.x - 10], [im.x + im.w + 10, p.width - MARGIN]]) {
      if (x1 - x0 < MIN_BESIDE_W) continue;
      const column = { x: x0, y: im.y, w: x1 - x0, h: bottomLimit - im.y };
      const hits = obstacles.filter((o) => overlaps(o, column));
      const bottom = Math.min(bottomLimit, ...hits.map((o) => o.y)) - 6;
      if (bottom - im.y >= 40) out.push({ page: im.page, x: x0, y: im.y, w: x1 - x0, h: bottom - im.y });
    }
  }
  return out.sort((a, b) => b.w * b.h - a.w * a.h);
}

export interface Segment { from: number; to: number; blank: boolean; startsFinding: boolean; inserts: number[] }

/**
 * Cut one page's body at finding starts and at the answer insertion points.
 * `inserts` holds indexes of the answers that go right after the segment.
 */
export function cutPage(p: PageLayout, starts: number[], answers: { index: number; y: number }[]): Segment[] {
  const top = p.headerBottom;
  const inside = (y: number) => y > top + 1 && y < p.footerTop - 1;
  const marks = [...p.items.filter((i) => i.str.trim()).map((i) => ({ a: i.y - 10, b: i.y + 4 })), ...p.images.map((r) => ({ a: r.y, b: r.y + r.h }))].filter(
    (m) => m.b > top && m.a < p.footerTop,
  );
  // Nothing is drawn below the last mark, so the empty tail of the page is free for answers.
  const last = Math.max(top, ...marks.map((m) => m.b));
  const tail = Math.min(p.footerTop, (borderBelow(p, last) ?? last + 2) + 1);
  const ys = [...new Set([top, ...starts.filter((y) => inside(y) && y < tail), ...answers.map((a) => Math.min(a.y, tail)), tail])].sort((a, b) => a - b);
  const out: Segment[] = [];
  for (let i = 0; i + 1 < ys.length; i++) {
    const [from, to] = [ys[i], ys[i + 1]];
    out.push({
      from,
      to,
      blank: !marks.some((m) => m.b > from + 3 && m.a < to - 3),
      startsFinding: starts.includes(from),
      inserts: answers.filter((a) => Math.min(a.y, tail) === to).map((a) => a.index),
    });
  }
  return out;
}

export { contentEnd };
