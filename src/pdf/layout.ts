import type { RawPage } from './extractItems';
import type { PageLayout, Pos, Rect, Region } from './types';

/** Approximate glyph extent around a baseline, in points. */
export const ASCENT = 10;
export const DESCENT = 4;
const MIN_PHOTO = 40;

const near = (a: number, b: number, tol = 2) => Math.abs(a - b) <= tol;

/** Heights of horizontal lines and box edges that together span a good part of the page width. */
function findBorders(p: RawPage): number[] {
  const edges = p.shapes
    .filter((s) => s.w > 8 && s.w * s.h < p.width * p.height * 0.8)
    .flatMap((s) => (s.h <= 3 ? [{ y: s.y + s.h / 2, w: s.w }] : [{ y: s.y, w: s.w }, { y: s.y + s.h, w: s.w }]))
    .sort((a, b) => a.y - b.y);
  const out: number[] = [];
  for (let i = 0; i < edges.length; ) {
    let j = i;
    let w = 0;
    while (j < edges.length && edges[j].y - edges[i].y <= 1) w += edges[j++].w;
    if (w > p.width * 0.4) out.push(edges[i].y);
    i = j;
  }
  return out;
}

/** Detect the page furniture that repeats on most pages, and keep only real photos. */
export function buildLayout(pages: RawPage[]): PageLayout[] {
  const need = Math.max(3, Math.ceil(pages.length / 2));
  const key = (s: string) => s.replace(/\d+/g, '#').trim();

  const textCount = new Map<string, number>();
  const textKeys = (p: RawPage, i: { y: number; str: string }) => `${key(i.str)}@${Math.round(i.y / 3)}/${Math.round(p.height)}`;
  for (const p of pages)
    for (const k of new Set(p.items.filter((i) => i.str.trim()).map((i) => textKeys(p, i))))
      textCount.set(k, (textCount.get(k) ?? 0) + 1);

  // In a very short document the last page often lacks the footer, so two pages are enough there.
  // Whole lines are compared, because single table words do repeat at the same height.
  const lineKey = (p: RawPage, y: number) =>
    `${key(p.items.filter((i) => Math.abs(i.y - y) <= 3).map((i) => i.str).join(' '))}@${Math.round(y / 3)}`;
  const shortFooter = (p: RawPage, y: number) =>
    pages.length <= 3 && y > p.height * 0.85 && pages.some((q) => q !== p && q.items.some((i) => i.str.trim() && lineKey(q, i.y) === lineKey(p, y)));

  const imageRepeats = (r: Rect) =>
    pages.filter((p) => p.rawImages.some((q) => near(q.x, r.x) && near(q.y, r.y) && near(q.w, r.w) && near(q.h, r.h))).length;

  return pages.map((p) => {
    const repeatedImages = new Set(p.rawImages.filter((r) => imageRepeats(r) >= need));
    const furniture = [
      ...p.items
        .filter((i) => i.str.trim() && (textCount.get(textKeys(p, i)) ?? 0) >= need)
        .map((i) => ({ top: i.y - ASCENT, bottom: i.y + DESCENT })),
      ...[...repeatedImages].map((r) => ({ top: r.y, bottom: r.y + r.h })),
    ];
    const heads = furniture.filter((f) => f.bottom < p.height * 0.25);
    const feet = furniture.filter((f) => f.top > p.height * 0.75);
    for (const i of p.items)
      if (i.str.trim() && shortFooter(p, i.y)) feet.push({ top: i.y - ASCENT, bottom: i.y + DESCENT });
    const borders = findBorders(p);
    let footerTop = feet.length ? Math.min(...feet.map((f) => f.top)) - 1 : p.height;
    // A rule drawn right above the footer belongs to it, unless it closes a table row or a frame.
    const closes = (y: number) => p.shapes.some((s) => s.h > 8 && Math.abs(s.y + s.h - y) < 2);
    const rule = borders.find((y) => y < footerTop && y > footerTop - 14 && !closes(y) && !p.items.some((i) => i.str.trim() && i.y > y && i.y < footerTop));
    if (feet.length && rule !== undefined) footerTop = rule - 1;
    return {
      page: p.page,
      width: p.width,
      height: p.height,
      items: p.items,
      editable: !p.rotated,
      headerBottom: heads.length ? Math.max(...heads.map((f) => f.bottom)) + 2 : 0,
      footerTop,
      shapes: p.shapes,
      borders: borders.filter((y) => y < footerTop),
      images: p.rawImages.filter(
        (r) => !repeatedImages.has(r) && r.w >= MIN_PHOTO && r.h >= MIN_PHOTO && r.w * r.h < p.width * p.height * 0.8,
      ),
    };
  });
}

export const before = (a: Pos, b: Pos) => a.page < b.page || (a.page === b.page && a.y < b.y);

export interface PlacedRect extends Rect { page: number }

/** The part of `page` covered by the region, without page header and footer. */
function span(p: PageLayout, r: Region): [number, number] | null {
  if (p.page < r.start.page || p.page > r.end.page) return null;
  const top = p.page === r.start.page ? r.start.y : p.headerBottom;
  const bottom = p.page === r.end.page ? Math.min(r.end.y, p.footerTop) : p.footerTop;
  return bottom > top ? [top, bottom] : null;
}

/** Original photos of a finding, in reading order (top to bottom, right to left). */
export function regionImages(pages: PageLayout[], r: Region): PlacedRect[] {
  return pages.flatMap((p) => {
    const s = span(p, r);
    if (!s) return [];
    return p.images
      .filter((i) => i.y + i.h / 2 >= s[0] && i.y + i.h / 2 < s[1])
      .sort((a, b) => (Math.abs(a.y - b.y) > 20 ? a.y - b.y : b.x - a.x))
      .map((i) => ({ ...i, page: p.page }));
  });
}

/** Bottom edges of the text and photos on a page. */
const bottoms = (p: PageLayout) => [...p.items.filter((i) => i.str.trim()).map((i) => i.y + DESCENT), ...p.images.map((i) => i.y + i.h)];
const tops = (p: PageLayout) => [...p.items.filter((i) => i.str.trim()).map((i) => i.y - ASCENT), ...p.images.map((i) => i.y)];

const REACH = 16;

/** The best cut among neighbouring borders: below a frame that closes, above one that opens. */
function cutAt(p: PageLayout, borders: number[]): number | undefined {
  const tall = p.shapes.filter((s) => s.h > 8);
  // Rounded corners make the sides of a frame end a little before its bottom edge.
  const nearest = (y: number) => borders.reduce((a, b) => (Math.abs(b - y) < Math.abs(a - y) ? b : a), Infinity);
  const closes = (b: number) => tall.some((s) => b - s.y - s.h < 5 && b - s.y - s.h > -1.2 && nearest(s.y + s.h) === b);
  const opens = (b: number) => tall.some((s) => s.y - b < 5 && s.y - b > -1.2 && nearest(s.y) === b);
  const last = borders.findLastIndex((b) => closes(b) && !opens(b));
  if (last < 0) return borders[0];
  return last + 1 < borders.length ? (borders[last] + borders[last + 1]) / 2 : borders[last] + 1;
}

/** Where to cut below content that ends at `y`, when a table or frame border is near. */
export function borderBelow(p: PageLayout, y: number): number | undefined {
  const next = Math.min(p.footerTop, ...tops(p).filter((t) => t > y - 1));
  return cutAt(p, p.borders.filter((b) => b >= y - 2 && b <= y + REACH && b <= next + 4));
}

/** Move a boundary placed just above a line of text up to the border that opens its row or frame. */
export function snapStart(pages: PageLayout[], pos: Pos): Pos {
  const p = pages[pos.page - 1];
  const above = Math.max(p.headerBottom, ...bottoms(p).filter((b) => b <= pos.y + 5));
  const border = cutAt(p, p.borders.filter((b) => b >= Math.max(above - 2, pos.y - REACH) && b <= pos.y + 5));
  if (border !== undefined) return { page: pos.page, y: border };
  // Tightly set lines: cut between the two baselines, not through the upper line.
  const line = pos.y + ASCENT + 1;
  const upper = Math.max(0, ...p.items.filter((i) => i.str.trim() && i.y < line - 4).map((i) => i.y));
  return upper + DESCENT > pos.y ? { page: pos.page, y: upper + (line - upper) * 0.3 } : pos;
}

export const snapRegion = (pages: PageLayout[], r: Region): Region => ({ start: snapStart(pages, r.start), end: snapStart(pages, r.end) });

/** Where the finding's own content (text and photos) ends: the place for an answer below it. */
export function contentEnd(pages: PageLayout[], r: Region): Pos {
  let out: Pos = { page: r.start.page, y: r.start.y + ASCENT + DESCENT };
  const images = regionImages(pages, r);
  for (const p of pages) {
    const s = span(p, r);
    if (!s) continue;
    const ys = [
      ...p.items.filter((i) => i.str.trim() && i.y > s[0] && i.y <= s[1]).map((i) => i.y + DESCENT),
      ...images.filter((i) => i.page === p.page).map((i) => i.y + i.h),
    ];
    if (!ys.length) continue;
    const bottom = Math.max(...ys);
    // Without a border, leave part of the gap to the next content with the finding. Never reach into what follows.
    const y = borderBelow(p, bottom) ?? bottom + Math.min(10, Math.max(2, (s[1] - bottom) * 0.45));
    out = { page: p.page, y: Math.min(y, s[1], p.footerTop) };
  }
  return out;
}
