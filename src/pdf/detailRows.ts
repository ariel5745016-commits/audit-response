import type { ParsedFinding } from './parseReport';
import { tidyHebrew, toLines } from './parseReport';
import { ASCENT } from './layout';
import type { PageLayout, Pos, Region, TextItem } from './types';

const DATE = /^\d{1,2}\.\d{1,2}\.\d{4}$/;
/** Columns of the finding rows on the checklist pages (the template is fixed). */
const DATE_X_MAX = 150;
const DESC_X = [172, 270] as const;

interface Row { date: string; text: string; region: Region }

const words = (s: string) => new Set(s.replace(/[^\p{L}\p{N}\s]/gu, '').split(/\s+/).filter((w) => w.length > 1));

function similarity(a: string, b: string) {
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return 0;
  let common = 0;
  for (const w of x) if (y.has(w)) common++;
  return common / Math.max(x.size, y.size);
}

/** Rows of the per-section finding tables that follow the summary table. */
export function detailRows(pages: PageLayout[]): Row[] {
  const first = pages.findIndex((p) => p.items.some((i) => i.y < 170 && /הבדיקות|שבוצעו/.test(i.str)));
  if (first < 0) return [];
  const body = pages.slice(first);

  // Everything that closes an open row: the next row, or the heading of the next checklist section.
  const starts: { pos: Pos; date: string }[] = [];
  const stops: Pos[] = [];
  for (const p of body) {
    for (const i of p.items) {
      if (i.y <= p.headerBottom || i.y >= p.footerTop) continue;
      const s = i.str.trim();
      if (DATE.test(s) && i.x < DATE_X_MAX) starts.push({ pos: { page: p.page, y: i.y - ASCENT - 1 }, date: s });
      // The section title sits about 25pt above its "תאור" column heading.
      if (s === 'תאור') stops.push({ page: p.page, y: Math.max(p.headerBottom, i.y - 40) });
    }
  }
  const last = body[body.length - 1];
  const docEnd: Pos = { page: last.page, y: last.footerTop };
  const order = (a: Pos, b: Pos) => a.page - b.page || a.y - b.y;
  const limits = [...starts.map((s) => s.pos), ...stops, docEnd].sort(order);

  return starts
    .sort((a, b) => order(a.pos, b.pos))
    .map(({ pos, date }) => {
      const end = limits.find((l) => order(l, pos) > 0) ?? docEnd;
      const items: TextItem[][] = body
        .filter((p) => p.page >= pos.page && p.page <= end.page)
        .map((p) =>
          p.items.filter((i) => {
            const c = i.x + i.w / 2;
            const top = p.page === pos.page ? pos.y : p.headerBottom;
            const bottom = p.page === end.page ? end.y : p.footerTop;
            return c >= DESC_X[0] && c < DESC_X[1] && i.y > top && i.y < bottom;
          }),
        );
      const text = items
        .flatMap((l) => toLines(l))
        .map((l) => l.map((i) => i.str.trim()).join(' '))
        .join(' ');
      return { date, text: tidyHebrew(text), region: { start: pos, end } };
    });
}

/** Match each summary-table finding to its row on the checklist pages (best pairs first). */
export function locateTemplateFindings(pages: PageLayout[], findings: ParsedFinding[]): (Region | undefined)[] {
  const rows = detailRows(pages);
  const pairs = findings.flatMap((f, fi) =>
    rows.map((r, ri) => ({ fi, ri, score: similarity(f.description, r.text) + (f.dueDate === r.date ? 0.2 : 0) })),
  );
  pairs.sort((a, b) => b.score - a.score || Math.abs(a.fi - a.ri) - Math.abs(b.fi - b.ri));
  const out: (Region | undefined)[] = findings.map(() => undefined);
  const used = new Set<number>();
  for (const { fi, ri, score } of pairs) {
    if (score < 0.6 || out[fi] || used.has(ri)) continue;
    out[fi] = rows[ri].region;
    used.add(ri);
  }
  // The summary sometimes lists the same finding twice while the body shows it once: share the row.
  for (const { fi, ri, score } of pairs) if (!out[fi] && score >= 1.2) out[fi] = rows[ri].region;
  return out;
}
