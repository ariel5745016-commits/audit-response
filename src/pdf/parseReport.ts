import type { Finding, ReportHeader } from '../model';
import type { PageItems, TextItem } from './types';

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

function parseHeader(p: PageItems | undefined): ReportHeader {
  const h: ReportHeader = { auditType: '', projectNumber: '', projectName: '', reportNumber: '', auditDate: '' };
  if (!p) return h;
  const top = toLines(p.items.filter((i) => i.y < 120)).map(lineText);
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

/** Column x-ranges in PDF points from the left. The report template is fixed. */
type Range = [number, number];
const COLS = {
  num: 480, // row-number column starts here
  type: [425, 480] as Range,
  owner: [365, 425] as Range,
  desc: [270, 365] as Range,
  date: [195, 270] as Range,
  rep: [130, 195] as Range,
  count: [40, 130] as Range,
};

const center = (i: TextItem) => i.x + i.w / 2;
const inCol = (i: TextItem, [a, b]: Range) => center(i) >= a && center(i) < b;
const cellText = (items: TextItem[], col: Range) =>
  clean(toLines(items.filter((i) => inCol(i, col))).map(lineText).join(' '));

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

const isTableHeaderPage = (p: PageItems) =>
  p.items.some((i) => i.str.trim() === 'הליקוי' && i.y < 260) &&
  p.items.some((i) => i.str.trim() === 'תאריך' && i.y < 260);

const isChecklistPage = (p: PageItems) =>
  p.items.some((i) => i.y < 170 && /הבדיקות|שבוצעו/.test(i.str));

export function parseReport(pages: PageItems[]): ParsedReport {
  const header = parseHeader(pages[0]);
  const findings: ParsedFinding[] = [];
  let inTable = false;
  // A row may continue across a page break: keep it open until the next anchor.
  let open: { num: number; page: number; items: TextItem[] } | null = null;

  const flush = () => {
    if (!open) return;
    const it = open.items;
    const count = Number(cellText(it, COLS.count).match(/\d+/)?.[0] ?? 0);
    findings.push({
      num: open.num,
      taskType: cellText(it, COLS.type),
      owner: cellText(it, COLS.owner),
      description: tidyHebrew(cellText(it, COLS.desc)),
      dueDate: cellText(it, COLS.date).match(DATE_RE)?.[0] ?? '',
      isRepeat: /כן/.test(cellText(it, COLS.rep)) || count > 0,
      repeatCount: count,
    });
    open = null;
  };

  for (const p of pages) {
    if (isChecklistPage(p)) break;
    const hasHeader = isTableHeaderPage(p);
    if (hasHeader) inTable = true;
    if (!inTable) continue;
    // Body starts below the page title and, if present, below the column-header row.
    let top = 115;
    if (hasHeader) {
      // The same words also appear in the findings, so look only above the first row number.
      const firstRow = Math.min(...p.items.filter((i) => i.y > top && i.x >= COLS.num && /^\d+$/.test(i.str.trim())).map((i) => i.y));
      const hdr = p.items.filter((i) => i.y < Math.min(260, firstRow - 3) && /^(המשימה|חזרות|נדרש|חוזר|ליקוי)$/.test(i.str.trim()));
      top = Math.max(...hdr.map((i) => i.y)) + 5;
    }
    const body = p.items.filter((i) => i.y > top && i.y < p.height - 30 && i.str.trim());
    const anchors = body.filter((i) => i.x >= COLS.num && /^\d+$/.test(i.str.trim())).sort((a, b) => a.y - b.y);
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
