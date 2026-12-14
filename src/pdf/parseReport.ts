import type { Finding, ReportHeader } from '../model';
import type { PageItems, PageLayout, Pos, TextItem } from './types';

export type ParsedFinding = Omit<Finding, 'id'>;
export interface ParsedReport { header: ReportHeader; findings: ParsedFinding[] }

const DATE_RE = /\d{1,2}\.\d{1,2}\.\d{4}/;

/** Group items into visual lines (y within tolerance); each line sorted right-to-left. */
export function toLines(items: TextItem[], tol = 3): TextItem[][] {
  const sorted = items.filter((i) => i.str.trim()).sort((a, b) => a.y - b.y);
  const lines: TextItem[][] = [];
  for (const it of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last[0].y - it.y) <= tol) last.push(it);
    else lines.push([it]);
  }
  return lines.map((l) => l.sort((a, b) => b.x + b.w - (a.x + a.w)));
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const lineText = (l: TextItem[]) => clean(l.map((i) => i.str.trim()).join(' '));

function parseHeader(pages: PageLayout[]): ReportHeader {
  const h: ReportHeader = { auditType: '', projectNumber: '', projectName: '', reportNumber: '', auditDate: '' };
  const topOf = (p: PageLayout) => toLines(p.items.filter((i) => i.y < (p.headerBottom || 120))).map(lineText);
  const p = pages.find((q) => topOf(q).some((l) => /דיווח/.test(l))) ?? pages[0]; // a cover letter may come first
  if (!p) return h;
  const top = topOf(p);
  h.auditType = top[0] ?? '';
  const rest = top.slice(1).join(' ');
  const PROJECT = /PR\s?\d+/;
  h.projectNumber = rest.match(PROJECT)?.[0].replace(/\s/, '') ?? '';
  h.reportNumber = rest.match(/דיווח\s*-?\s*(\d+)/)?.[1] ?? rest.match(/(\d+)\s*-?\s*דיווח/)?.[1] ?? '';
  h.projectName = clean(rest.replace(PROJECT, '').split('|')[0]).replace(/^[–-]\s*|\s*[–-]$/g, '');
  const lines = toLines(p.items).map(lineText);
  const dateLine = lines.find((l) => /ביצוע/.test(l) && DATE_RE.test(l)) ?? lines.find((l) => DATE_RE.test(l));
  h.auditDate = dateLine?.match(DATE_RE)?.[0] ?? '';
  return h;
}

export type Range = [number, number];
const center = (i: TextItem) => i.x + i.w / 2;
export const inCol = (i: TextItem, [a, b]: Range) => center(i) >= a && center(i) < b;
const cellText = (items: TextItem[], col: Range) =>
  clean(toLines(items.filter((i) => inCol(i, col))).map(lineText).join(' '));

/**
 * Column ranges of a table, found by its heading: `names` lists a word of every column from right to left.
 * The edges are the ruled lines between the headings or, without lines, the middle of the gap.
 * Null when the line is not this table's heading.
 */
export function columnsOf(p: PageItems & { shapes?: PageLayout['shapes'] }, line: TextItem[], names: RegExp[]): Range[] | null {
  const heads: { left: number; right: number }[] = [];
  let k = 0;
  for (const i of line) {
    while (k < names.length && !names[k].test(i.str.trim())) {
      // Another word of the heading found last ("תאריך סיום"), or not this table.
      if (!heads.length) return null;
      break;
    }
    if (k < names.length && names[k].test(i.str.trim())) {
      heads.push({ left: i.x, right: i.x + i.w });
      k++;
    } else heads[heads.length - 1].left = Math.min(heads[heads.length - 1].left, i.x);
  }
  if (k < names.length) return null;
  const y = line[0].y;
  const rules = (p.shapes ?? []).filter((s) => s.w < 2 && s.h > 8 && s.y - 15 < y && s.y + s.h > y - 5).map((s) => s.x + s.w / 2);
  const edges = heads.slice(1).map((h, n) => {
    const [a, b] = [h.right, heads[n].left];
    return rules.find((x) => x > a - 2 && x < b + 2) ?? (a + b) / 2;
  });
  return heads.map((_, n) => [edges[n] ?? 0, n ? edges[n - 1] : p.width]);
}

/** Repair artifacts of visual-order extraction in Hebrew text. */
export function tidyHebrew(s: string): string {
  // Brackets are mirrored in right-to-left text, so some files yield ")text(".
  const first = s.search(/[()]/);
  const mirrored = first >= 0 && s[first] === ')' && s.indexOf('(', first) > 0;
  const swapped = mirrored ? s.replace(/[()]/g, (c) => (c === '(' ? ')' : '(')) : s;
  return clean(
    swapped
      .replace(/(\S)\s+([‘’'׳])\s+(?=\S)/g, '$1$2') // "ג ‘ ירפה" -> "ג‘ירפה"
      .replace(/([א-ת])\s+(["״])\s+([א-ת])(?![א-ת])/g, '$1$2$3') // 'חז " ל' -> 'חז"ל'
      .replace(/‘|’/g, "'")
      .replace(/\(\s+/g, '(')
      .replace(/\s+([,.;:)])/g, '$1'), // "מילה ," -> "מילה,"
  );
}

/** Where the checklists start: the summary table ends there at the latest. */
export function checklistStart(pages: PageLayout[]): Pos | null {
  for (const p of pages) for (const l of toLines(p.items)) if (/^רשימת הבדיקות( שבוצעו)?:?$/.test(lineText(l))) return { page: p.page, y: l[0].y };
  return null;
}

const SUMMARY_COLUMNS = [/^מספר/, /^סוג/, /^אחראי/, /^תיאור/, /^תאריך/, /^האם/, /^מספר/];

const summaryHeading = (p: PageLayout) =>
  toLines(p.items).flatMap((l) => {
    const cols = columnsOf(p, l, SUMMARY_COLUMNS);
    return cols ? [{ y: l[0].y, cols }] : [];
  })[0];

/** The pages of the first report, when several reports were joined into one file. */
export function firstReport(pages: PageLayout[]): PageLayout[] {
  const stop = checklistStart(pages);
  const next = stop ? pages.findIndex((p) => p.page > stop.page && summaryHeading(p)) : -1;
  return next < 0 ? pages : pages.slice(0, next);
}

/** Read the numbered findings table at the start of the report. */
export function parseReport(pages: PageLayout[]): ParsedReport {
  const header = parseHeader(pages);
  const findings: ParsedFinding[] = [];
  const stop = checklistStart(pages);
  let cols: Range[] | null = null;
  let ruled = false;
  // A row may continue across a page break: keep it open until the next anchor.
  let open: { num: number; page: number; items: TextItem[] } | null = null;

  const flush = () => {
    if (!open || !cols) return;
    const it = open.items;
    const [, type, owner, desc, date, rep, count] = cols;
    const repeats = Number(cellText(it, count).match(/\d+/)?.[0] ?? 0);
    findings.push({
      num: open.num,
      taskType: cellText(it, type),
      owner: cellText(it, owner),
      description: tidyHebrew(cellText(it, desc)),
      dueDate: cellText(it, date).match(DATE_RE)?.[0] ?? '',
      isRepeat: /כן/.test(cellText(it, rep)) || repeats > 0,
      repeatCount: repeats,
    });
    open = null;
  };

  for (const p of pages) {
    if (stop && p.page > stop.page) break;
    let top = p.headerBottom || (p.page > 1 ? 115 : 0);
    const heading = summaryHeading(p);
    if (heading) cols = heading.cols;
    if (!cols) continue;
    const [num] = cols;
    const isNumber = (i: TextItem) => inCol(i, num) && /^\d+$/.test(i.str.trim());
    if (heading) {
      // The heading takes a few lines, and its words also appear in the findings: it ends above the first row number.
      const firstRow = Math.min(...p.items.filter((i) => i.y > heading.y && isNumber(i)).map((i) => i.y));
      const words = p.items.filter((i) => i.y >= heading.y && i.y < Math.min(heading.y + 80, firstRow - 3) && /^(המשימה|חזרות|נדרש|חוזר|ליקוי|הליקוי|סגירת)$/.test(i.str.trim()));
      top = Math.max(heading.y, ...words.map((i) => i.y)) + 5;
    }
    // Text below the last ruled row is not part of the table.
    const rules = p.shapes.filter((s) => s.w < 2 && s.h > 8 && s.y + s.h > top && Math.abs(s.x + s.w / 2 - num[0]) < 3);
    if (ruled && !rules.length) break; // the table ended on the previous page
    ruled = rules.length > 0;
    const bottom = Math.min(stop?.page === p.page ? stop.y - 3 : Infinity, rules.length ? Math.max(...rules.map((s) => s.y + s.h)) + 2 : Infinity, p.footerTop, p.height - 30);
    const body = p.items.filter((i) => i.y > top && i.y < bottom && i.str.trim());
    const anchors = body.filter(isNumber).sort((a, b) => a.y - b.y);
    const firstY = anchors[0]?.y ?? Infinity;
    if (open) {
      // Keep the continuation below the row's first part when its lines are sorted by height.
      const o = open as { page: number; items: TextItem[] };
      const shift = (p.page - o.page) * 10000;
      o.items.push(...body.filter((i) => i.y < firstY - 3).map((i) => ({ ...i, y: i.y + shift })));
    }
    anchors.forEach((a, idx) => {
      flush();
      const end = anchors[idx + 1]?.y ?? Infinity;
      open = { num: Number(a.str.trim()), page: p.page, items: body.filter((i) => i !== a && i.y >= a.y - 3 && i.y < end - 3) };
    });
  }
  flush();
  return { header, findings };
}
