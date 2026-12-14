import type { RawPage } from './extractItems';
import { toLines } from './parseReport';
import type { PageLayout, Pos, Rect, Region } from './types';

/** Approximate glyph extent around a baseline, in points. */
export const ASCENT = 10;
export const DESCENT = 4;
const MIN_PHOTO = 30;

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

interface Line { top: number; bottom: number; y: number; text: string }

/** Lines of text on a page, top to bottom. */
const linesOf = (p: RawPage): Line[] =>
  toLines(p.items).map((l) => ({ y: l[0].y, top: l[0].y - ASCENT, bottom: l[0].y + DESCENT, text: l.map((i) => i.str.trim()).join(' ') }));

/** Detect the page furniture that repeats on most pages, and keep only real photos. */
export function buildLayout(pages: RawPage[]): PageLayout[] {
  const need = Math.max(2, Math.ceil(pages.length / 2));
  const lines = pages.map(linesOf);
  const byText = new Map<string, { page: number; y: number; height: number; text: string }[]>();
  const key = (s: string) => s.replace(/\d+/g, '#');
  pages.forEach((p, n) => {
    for (const l of lines[n]) byText.set(key(l.text), [...(byText.get(key(l.text)) ?? []), { page: p.page, y: l.y, height: p.height, text: l.text }]);
  });
  // Whole lines are compared, because single words and row numbers do repeat at the same height.
  // The numbers in them must repeat too, or count the pages: "סעיף 2.1" and "סעיף 3.4" are two findings.
  const lineRepeats = (p: RawPage, l: Line) => {
    const same = byText.get(key(l.text))!.filter((o) => near(o.y, l.y, 3) && near(o.height, p.height));
    const countsPages = (shift: number) => {
      const own = same.filter((o) => o.text.split(/\D+/).includes(String(o.page + shift)));
      return own.some((o) => o.page === p.page) && own.length >= need;
    };
    return same.filter((o) => o.text === l.text).length >= need || [0, -1, 1, -2, 2].some(countsPages);
  };
  const imageRepeats = (r: Rect) =>
    pages.filter((p) => p.rawImages.some((q) => near(q.x, r.x) && near(q.y, r.y) && near(q.w, r.w) && near(q.h, r.h))).length;

  // Photos that open a page also share their place, but a logo is on (almost) every page.
  // What is too small for a photo may be missing more often: the last page tends to have a shorter footer.
  const isPhotoSize = (r: Rect) => r.w >= MIN_PHOTO && r.h >= MIN_PHOTO;
  const needImage = (r: Rect) => (isPhotoSize(r) ? Math.ceil(pages.length * 0.8) : need);

  return pages.map((p, n) => {
    const images = p.rawImages
      .filter((r) => r.w * r.h < p.width * p.height * 0.8) // a background is neither a photo nor furniture
      .map((r) => ({ r, top: r.y, bottom: r.y + r.h, repeats: imageRepeats(r) }));
    const parts = [
      ...images.map((i) => ({ top: i.top, bottom: i.bottom, fixed: pages.length > 1 && i.repeats >= needImage(i.r) })),
      ...lines[n].map((l) => ({ top: l.top, bottom: l.bottom, fixed: lineRepeats(p, l) })),
    ];
    // Furniture is what repeats from the edge of the page inwards. The first other line ends it, so a photo or
    // a table row that happens to sit at the same height on many pages is never taken for a header.
    let headerBottom = 0;
    for (const f of [...parts].sort((a, b) => a.top - b.top)) {
      if (!f.fixed || f.bottom >= p.height * 0.25) break;
      headerBottom = Math.max(headerBottom, f.bottom + 2);
    }
    let footerTop = p.height;
    for (const f of [...parts].sort((a, b) => b.bottom - a.bottom)) {
      if (!f.fixed || f.top <= p.height * 0.75) break;
      footerTop = Math.min(footerTop, f.top - 1);
    }
    const borders = findBorders(p);
    // A rule drawn right above the footer belongs to it, unless it closes a table row or a frame.
    const closes = (y: number) => p.shapes.some((s) => s.h > 8 && Math.abs(s.y + s.h - y) < 2);
    const rule = borders.find((y) => y < footerTop && y > footerTop - 14 && !closes(y) && !p.items.some((i) => i.str.trim() && i.y > y && i.y < footerTop));
    if (footerTop < p.height && rule !== undefined) footerTop = rule - 1;
    return {
      page: p.page,
      width: p.width,
      height: p.height,
      items: p.items,
      editable: !p.rotated,
      headerBottom,
      footerTop,
      shapes: p.shapes,
      borders: borders.filter((y) => y < footerTop),
      images: images
        .filter((i) => i.bottom > headerBottom && i.top < footerTop && isPhotoSize(i.r))
        .filter((i) => i.repeats < Math.max(3, pages.length * 0.9)) // a watermark
        .map((i) => i.r),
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
