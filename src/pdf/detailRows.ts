import type { ParsedFinding } from './parseReport';
import { checklistStart, columnsOf, inCol, tidyHebrew, toLines, type Range } from './parseReport';
import { ASCENT } from './layout';
import type { PageLayout, Pos, Region } from './types';

const DATE = /^\d{1,2}\.\d{1,2}\.\d{4}$/;
/** Headings of the finding tables on the checklist pages. */
const DETAIL_COLUMNS = [/^סוג/, /^סעיף/, /^אחראי/, /^תיאור/, /^תאריך/];

interface Row { date: string; text: string; taskType: string; owner: string; region: Region }

const words = (s: string) => new Set(s.replace(/[^\p{L}\p{N}\s]/gu, '').split(/\s+/).filter((w) => w.length > 1));

function similarity(a: string, b: string) {
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return 0;
  let common = 0;
  for (const w of x) if (y.has(w)) common++;
  return common / Math.max(x.size, y.size);
}

/**
 * Rows of the per-section finding tables that follow the summary table.
 * `taskTypes` are the kinds of task in the summary: they mark a row whose date was left empty.
 */
export function detailRows(pages: PageLayout[], taskTypes: string[] = []): Row[] {
  const from = checklistStart(pages);
  if (!from) return [];
  const body = pages.slice(from.page - 1);
  const cols = body.flatMap((p) => toLines(p.items).map((l) => columnsOf(p, l, DETAIL_COLUMNS))).find((c) => c);
  if (!cols) return [];
  const [type, , owner, desc, due] = cols;
  const kinds = new Set(taskTypes.map((t) => t.split(' ')[0]).filter(Boolean));

  // Everything that closes an open row: the next row, or the heading of the next checklist section.
  const starts: { pos: Pos; date: string }[] = [];
  const stops: Pos[] = [];
  for (const p of body) {
    for (const l of toLines(p.items)) {
      const y = Math.min(...l.map((i) => i.y));
      if (y <= p.headerBottom || y >= p.footerTop || (p.page === from.page && y <= from.y)) continue;
      const pos = { page: p.page, y: y - ASCENT - 1 };
      const date = l.find((i) => DATE.test(i.str.trim()) && inCol(i, due))?.str.trim() ?? '';
      const isRow = l.some((i) => inCol(i, type) && kinds.has(i.str.trim().split(' ')[0])) && l.some((i) => inCol(i, desc));
      if (date || isRow) starts.push({ pos, date });
      // The section title sits about 25pt above its "מס' | תאור | הערה" heading.
      if (/^מס\S*( \S)? תאור( הער|$)/.test(l.map((i) => i.str.trim()).join(' '))) stops.push({ page: p.page, y: Math.max(p.headerBottom, y - 40) });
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
      const items = body
        .filter((p) => p.page >= pos.page && p.page <= end.page)
        .flatMap((p) => {
          const top = p.page === pos.page ? pos.y : p.headerBottom;
          const bottom = p.page === end.page ? end.y : p.footerTop;
          return toLines(p.items.filter((i) => i.y > top && i.y < bottom));
        });
      const cell = (col: Range) => tidyHebrew(items.map((l) => l.filter((i) => inCol(i, col)).map((i) => i.str.trim()).join(' ')).join(' '));
      return { date, text: cell(desc), taskType: cell(type), owner: cell(owner), region: { start: pos, end } };
    });
}

export interface Located { findings: (ParsedFinding & { region?: Region })[]; warnings: string[] }

/**
 * Match each summary-table finding to its row on the checklist pages (best pairs first).
 * A row that the summary does not list is added as a finding of its own, so nothing is left unanswered.
 */
export function locateTemplateFindings(pages: PageLayout[], findings: ParsedFinding[]): Located {
  const rows = detailRows(pages, findings.map((f) => f.taskType));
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

  const last = Math.max(0, ...findings.map((f) => f.num));
  const extra = rows
    .filter((r, ri) => !used.has(ri) && r.text)
    .map((r, i) => ({ num: last + 1 + i, taskType: r.taskType, owner: r.owner, description: r.text, dueDate: r.date, isRepeat: false, repeatCount: 0, region: r.region }));
  const warnings = !extra.length
    ? []
    : findings.length
      ? [`בגוף הדוח נמצאו ליקויים שלא מופיעים בטבלת הסיכום. הם נוספו בסוף הרשימה: ${extra.map((f) => f.num).join(', ')}.`]
      : ['לא נמצאה בדוח טבלת סיכום. הממצאים נאספו מגוף הדוח.'];
  return { findings: [...findings.map((f, i) => ({ ...f, region: out[i] })), ...extra], warnings };
}
