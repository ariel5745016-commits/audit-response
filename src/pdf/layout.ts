import type { RawPage } from './extractItems';
import type { PageLayout, Pos, Rect, Region } from './types';

/** Approximate glyph extent around a baseline, in points. */
export const ASCENT = 10;
export const DESCENT = 4;
const MIN_PHOTO = 40;

const near = (a: number, b: number, tol = 2) => Math.abs(a - b) <= tol;

/** Detect the page furniture that repeats on most pages, and keep only real photos. */
export function buildLayout(pages: RawPage[]): PageLayout[] {
  const need = Math.max(3, Math.ceil(pages.length / 2));
  const key = (s: string) => s.replace(/\d+/g, '#').trim();

  const textCount = new Map<string, number>();
  const textKeys = (p: RawPage, i: { y: number; str: string }) => `${key(i.str)}@${Math.round(i.y / 3)}/${Math.round(p.height)}`;
  for (const p of pages)
    for (const k of new Set(p.items.filter((i) => i.str.trim()).map((i) => textKeys(p, i))))
      textCount.set(k, (textCount.get(k) ?? 0) + 1);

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
    return {
      page: p.page,
      width: p.width,
      height: p.height,
      items: p.items,
      editable: !p.rotated,
      headerBottom: heads.length ? Math.max(...heads.map((f) => f.bottom)) + 2 : 0,
      footerTop: feet.length ? Math.min(...feet.map((f) => f.top)) : p.height,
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
    // Leave part of the gap to the next content with the finding: a table or frame border may be drawn there.
    const bottom = Math.max(...ys);
    out = { page: p.page, y: Math.min(bottom + Math.min(10, Math.max(2, (s[1] - bottom) * 0.45)), p.footerTop) };
  }
  return out;
}
