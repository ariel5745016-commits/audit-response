import type { ReportHeader } from '../model';
import { ASCENT } from './layout';
import { tidyHebrew, toLines, type ParsedFinding } from './parseReport';
import type { PageLayout, Pos, Region, TextItem } from './types';

/**
 * Readers for report templates whose findings can be recognised without AI.
 * Columns and labels are found by their headings, not by fixed coordinates.
 */
export interface TemplateResult {
  header: ReportHeader;
  findings: (ParsedFinding & { region?: Region })[];
  /** Doubts the user should check before answering. */
  warnings: string[];
}

interface Row { page: number; y: number; items: TextItem[]; cells: string[] }

const COLUMN_GAP = 12;
const right = (i: TextItem) => i.x + i.w;
const center = (i: TextItem) => i.x + i.w / 2;
const text = (items: TextItem[]) => tidyHebrew(items.map((i) => i.str.trim()).join(' '));
const textOf = (items: TextItem[]) => text(toLines(items).flat());

/** Body lines of the whole document in reading order, without the repeating header and footer. */
function rowsOf(pages: PageLayout[]): Row[] {
  return pages.flatMap((p) => {
    const top = p.page === 1 ? 0 : p.headerBottom;
    return toLines(p.items.filter((i) => i.y > top && i.y - ASCENT < p.footerTop)).map((items) => {
      const groups: TextItem[][] = [];
      items.forEach((it, i) => {
        if (i && items[i - 1].x - right(it) <= COLUMN_GAP) groups[groups.length - 1].push(it);
        else groups.push([it]);
      });
      return { page: p.page, y: items[0].y, items, cells: groups.map(text) };
    });
  });
}

const line = (r: Row) => r.cells.join(' | ');
const startOf = (r: Row): Pos => ({ page: r.page, y: r.y - ASCENT - 1 });
const regionOf = (pages: PageLayout[], first: Row, next: Row | undefined): Region => {
  const last = pages[pages.length - 1];
  return { start: startOf(first), end: next ? startOf(next) : { page: last.page, y: last.footerTop } };
};

/** 5/2/30 and 05/02/2030 both become 05.02.2030. */
function toDate(s: string): string {
  const m = s.match(/(\d{1,2})[/.](\d{1,2})[/.](\d{4}|\d{2})(?!\d)/);
  return m ? `${m[1].padStart(2, '0')}.${m[2].padStart(2, '0')}.${m[3].length === 2 ? '20' : ''}${m[3]}` : '';
}

const finding = (num: number, description: string, region: Region, owner = '', dueDate = '') => ({
  num, taskType: '', owner, description, dueDate, isRepeat: false, repeatCount: 0, region,
});

const countWarning = (declared: number | undefined, found: number) =>
  declared === undefined || declared === found ? [] : [`בדוח רשומים ${declared} ממצאים, אבל זוהו ${found}.`];

const needsNothing = (state: string) => (/תקין/.test(state) && !/לא תקין/.test(state)) || /לא רלוונטי|לא נבדק/.test(state);

/** Table "# | סעיף | חומרה | ממצאים"; every checked item is a row and the severity tells the findings apart. */
function readSeverityTable(pages: PageLayout[], rows: Row[]): TemplateResult | null {
  const isHeading = (r: Row) => line(r) === '# | סעיף | חומרה | ממצאים';
  const at = rows.findIndex(isHeading);
  if (at < 0) return null;
  const edges = rows[at].items.map(right);
  // Cells are aligned to the right edge of their column.
  const column = (i: TextItem) => edges.findLastIndex((e) => e + 3 >= right(i));

  const iconWidth = (20 * pages[0].width) / 595;

  const findings: TemplateResult['findings'] = [];
  let open: { first: Row; num: number; items: TextItem[] } | null = null;
  const close = (next: Row | undefined) => {
    if (!open) return;
    const { first, num, items } = open;
    open = null;
    const cell = (n: number) => items.filter((i) => column(i) === n);
    if (needsNothing(textOf(cell(2)))) return;
    const body = toLines(cell(3));
    // Three labels side by side close the cell; in a narrow column a label moves to the next line.
    const LABEL = /^(לטיפול:|אחריות:|לו"ז)/;
    const labelsIn = (l: TextItem[]) => l.filter((i) => LABEL.test(i.str.trim()));
    const split = body.findIndex((l) => labelsIn(l).length > 1);
    const about = split < 0 ? body : body.slice(0, split);
    const details = split < 0 ? [] : body.slice(split).flat();
    const labels = labelsIn(details).sort((a, b) => right(b) - right(a));
    // The value starts under the small icon that precedes its label.
    const under = (label: RegExp) => {
      const k = labels.findIndex((i) => label.test(i.str));
      const own = details.filter((i) => !labels.includes(i) && !/^לביצוע:/.test(i.str.trim()) && labels.findLastIndex((l) => right(l) + iconWidth >= right(i)) === k);
      return k < 0 ? '' : textOf(own.filter((i) => /[\p{L}\p{N}]/u.test(i.str)));
    };
    const due = under(/לו"ז/);
    findings.push(
      finding(
        num,
        text(about.flat()).replace(/^תיאור הממצא:\s*/, '') || textOf(cell(1)),
        regionOf(pages, first, next),
        under(/אחריות/),
        toDate(due) || (/מיידי/.test(due) ? 'מיידי' : ''),
      ),
    );
  };
  for (const r of rows.slice(at + 1)) {
    if (isHeading(r)) continue; // repeated at the top of every page
    const lead = r.items.find((i) => column(i) === 0);
    if (lead) {
      close(r); // a new row, or the title of the next group
      const n = lead.str.trim();
      if (/^\d+$/.test(n)) open = { first: r, num: Number(n), items: [] };
    }
    const shift = open ? (r.page - (open as { first: Row }).first.page) * 10000 : 0;
    (open as { items: TextItem[] } | null)?.items.push(...r.items.map((i) => ({ ...i, y: i.y + shift })));
  }
  close(undefined);
  if (new Set(findings.map((f) => f.num)).size !== findings.length) findings.forEach((f, i) => (f.num = i + 1));

  const intro = rows.slice(0, at);
  const value = (label: string) => {
    const k = intro.findIndex((r) => r.cells.some((c) => c.startsWith(label)));
    if (k < 0) return '';
    const first = intro[k].cells.find((c) => c.startsWith(label))!.slice(label.length);
    const more = intro[k + 1]; // a long value wraps to the next line
    return tidyHebrew(`${first} ${more && !more.cells.some((c) => c.includes(':')) ? more.cells[0] : ''}`);
  };
  const totals = intro.slice(intro.findIndex((r) => /^סיכום ממצאים/.test(line(r))) + 1).flatMap((r) => [...line(r).matchAll(/([^:|]+):\s*(\d+)/g)]);
  const declared = totals.length ? totals.reduce((n, [, label, v]) => n + (needsNothing(label) ? 0 : Number(v)), 0) : undefined;
  return {
    header: { auditType: intro[Math.max(0, intro.findIndex((r) => /^פרטים:/.test(line(r))) - 1)]?.cells[0] ?? '', projectNumber: '', projectName: value('שם האתר:'), reportNumber: '', auditDate: toDate(value('תאריך ביצוע:')) },
    findings,
    warnings: countWarning(declared, findings.length),
  };
}

/** Checklist "# | נושא | סטטוס" where each finding is a card titled "סעיף 3.8 …". */
function readTaskCards(pages: PageLayout[], rows: Row[]): TemplateResult | null {
  const about = rows.findIndex((r) => /גרסת דוח:\s*\d+/.test(line(r)));
  const isHeading = (r: Row) => line(r) === '# | נושא | סטטוס';
  if (about < 0 || !rows.some(isHeading)) return null;

  const CARD = /^סעיף (\d+(?:\.\d+)+)\s*(.*)$/;
  const isCard = (k: number) => CARD.test(rows[k].cells[0]) && rows.slice(k + 1, k + 4).some((r) => /^נוצר על ידי/.test(r.cells[0]));
  // A card ends at the next card, at the title row of the next section, or at the closing notes.
  const isEnd = (k: number) => isCard(k) || isHeading(rows[k]) || (rows[k + 1] && isHeading(rows[k + 1])) || line(rows[k]) === 'הערות';

  const findings: TemplateResult['findings'] = [];
  const carded = new Set<string>();
  rows.forEach((r, k) => {
    if (!isCard(k)) return;
    const [, section, title] = r.cells[0].match(CARD)!;
    let end = k + 1;
    while (end < rows.length && !isEnd(end)) end++;
    const parts: string[][] = [];
    let into: string[] | null = null;
    for (const l of rows.slice(k + 1, end)) {
      const s = line(l);
      if (/^(תיאור הליקוי|הערות הבודק):?$/.test(s)) parts.push((into = []));
      else if (/^תיעוד מצולם/.test(s)) into = null;
      else into?.push(s);
    }
    const body = parts.map((p) => p.join(' ').trim()).filter(Boolean);
    const joined = body.reduce((a, b) => (a ? `${a.replace(/[.\s]+$/, '')}. ${b}` : b), '');
    carded.add(section);
    findings.push(finding(findings.length + 1, tidyHebrew([`סעיף ${section} ${title}`.trim(), joined].filter(Boolean).join(': ')), regionOf(pages, r, rows[end])));
  });

  const bare = rows
    .filter((r) => r.cells.length >= 3 && /^\d+(\.\d+)+$/.test(r.cells[0]) && /לא תקין/.test(r.cells[r.cells.length - 1]) && !carded.has(r.cells[0]))
    .map((r) => `סעיף ${r.cells[0]} (${r.cells[1]}) מסומן "לא תקין" בלי פירוט, ולכן לא נוסף כממצא.`);

  /** Value below a centred column heading. */
  const below = (label: string, until: RegExp) => {
    const k = rows.findIndex((r) => r.items.some((i) => i.str.trim() === label));
    if (k < 0) return '';
    const heads = rows[k].items;
    const stop = rows.findIndex((r, n) => n > k && until.test(line(r)));
    const own = rows
      .slice(k + 1, stop < 0 ? k + 2 : stop)
      .flatMap((r) => r.items)
      .filter((i) => heads.reduce((a, b) => (Math.abs(center(b) - center(i)) < Math.abs(center(a) - center(i)) ? b : a)).str.trim() === label);
    return textOf(own);
  };
  const declared = numberBelow(rows, 'ממצאים ומשימות');
  return {
    header: {
      auditType: rows[about - 1]?.cells[0] ?? '',
      projectNumber: '',
      projectName: below('שם הפרוייקט', /^(מיקום הדיווח|יוצר הדוח)/),
      reportNumber: line(rows[about]).match(/גרסת דוח:\s*(\d+)/)![1],
      auditDate: toDate(line(rows[about]).split('תאריך ביקורת:')[1] ?? ''),
    },
    findings,
    warnings: [...countWarning(/^\d+$/.test(declared) ? Number(declared) : undefined, findings.length), ...bare],
  };
}

/** The number printed right below a heading of the totals row. */
function numberBelow(rows: Row[], label: string): string {
  const k = rows.findIndex((r) => r.items.some((i) => i.str.trim() === label));
  const head = rows[k]?.items.find((i) => i.str.trim() === label);
  return rows[k + 1]?.items.find((i) => Math.abs(center(i) - center(head!)) < 15)?.str.trim() ?? '';
}

/** Null when the report is in none of these templates. */
export function readKnownTemplate(pages: PageLayout[]): TemplateResult | null {
  const rows = rowsOf(pages);
  return readSeverityTable(pages, rows) ?? readTaskCards(pages, rows);
}
