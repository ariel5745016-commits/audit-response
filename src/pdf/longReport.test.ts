import { describe, it, expect } from 'vitest';
import type { RawPage } from './extractItems';
import { buildLayout, regionImages } from './layout';
import { locateTemplateFindings } from './detailRows';
import { parseReport } from './parseReport';
import type { Rect, TextItem } from './types';

/** Word centred on `cx`, as the cells of the main template are. `k` is the print scale. */
const word = (cx: number, y: number, str: string): TextItem => ({ x: cx - str.length * 2.2, y, w: str.length * 4.4, str });
const line = (right: number, y: number, words: string[]) => {
  let x = right;
  return words.map((str) => {
    const w = str.length * 4.4;
    x -= w + 3;
    return { x: x + 3, y, w, str };
  });
};
const photo: Rect = { x: 371, y: 124, w: 174, h: 174 };

interface Entry { num: number; desc: string[][]; due?: string; photos?: Rect[] }

/** An invented report in the main template: details, summary table, then one checklist page per finding. */
function report(entries: Entry[], { k = 1, perPage = 4, skipInSummary = [] as number[] } = {}) {
  const pages: RawPage[] = [];
  const add = (items: TextItem[], rawImages: Rect[] = []) =>
    pages.push({
      page: pages.length + 1, width: 595 * k, height: 842 * k, rotated: false, shapes: [],
      items: [...line(410, 52, ['מבדק', 'בקרה', 'לדוגמה']), ...line(460, 73, ['PR00123456', 'רחוב', 'האלון']), ...line(430, 94, ['מספר', 'דיווח', '-', '777']), ...items]
        .map((i) => ({ ...i, x: i.x * k, y: i.y * k, w: i.w * k })),
      rawImages: [{ x: 493, y: 14, w: 103, h: 59 }, { x: 1, y: 744, w: 594, h: 97 }, ...rawImages].map((r) => ({ x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k })),
    });
  const heading = [word(517, 180, 'מספר'), word(466, 180, 'סוג'), word(398, 180, 'אחראי'), word(337, 180, 'תיאור'), word(303, 180, 'הליקוי'),
    word(256, 180, 'תאריך'), word(226, 180, 'סיום'), word(182, 180, 'האם'), word(155, 180, 'ליקוי'), word(93, 180, 'מספר'), word(466, 193, 'המשימה'), word(241, 193, 'נדרש')];
  add(line(500, 200, ['ביצוע', 'המבדק', '05.02.2030']));
  const listed = entries.filter((e) => !skipInSummary.includes(e.num));
  for (let i = 0; i < listed.length; i += perPage)
    add([
      ...(i ? [] : heading),
      ...listed.slice(i, i + perPage).flatMap((e, n) => {
        const y = (i ? 124 : 220) + n * 70;
        return [word(517, y, String(e.num)), word(466, y, 'משימה'), word(466, y + 12, 'מתקנת'), word(398, y, 'ישראלי'), ...e.desc.flatMap((l, j) => line(355, y + j * 12, l)),
          ...(e.due ? [word(241, y, e.due)] : []), word(166, y, 'לא'), word(91, y, '0')];
      }),
    ]);
  entries.forEach((e, n) => {
    add([
      ...(n ? [] : line(395, 141, ['רשימת', 'הבדיקות', 'שבוצעו'])),
      ...line(540, 182, ['תמרור', 'ושילוט']), ...line(511, 208, ["מס'", 'תאור', 'הערה']), word(528, 221, String(n + 1)), ...line(459, 221, ['תקינות', 'וניקיון']),
      word(499, 340, 'סוג'), word(480, 340, 'המשימה'), word(416, 340, 'סעיף'), word(341, 340, 'אחראי'), word(239, 340, 'תיאור'), word(211, 340, 'ליקוי'), word(150, 340, 'תאריך'), word(122, 340, 'סיום'),
      word(499, 370, 'משימה'), word(499, 382, 'מתקנת'), word(416, 370, 'תמרור'), word(324, 370, 'ישראלי'), ...e.desc.flatMap((l, j) => line(262, 370 + j * 12, l)), ...(e.due ? [word(138, 370, e.due)] : []),
    ]);
    if (e.photos) add([], e.photos); // the photos moved to the next page
  });
  return buildLayout(pages);
}

const read = (pages: ReturnType<typeof buildLayout>) => locateTemplateFindings(pages, parseReport(pages).findings);
const entry = (num: number, over: Partial<Entry> = {}): Entry => ({ num, desc: [['להחליף', 'שלט', String(100 + num)], ['ליד', 'שער', String(200 + num)]], due: '01.03.2030', ...over });
const many = Array.from({ length: 120 }, (_, i) => entry(i + 1, { photos: [photo] }));

describe('long reports', () => {
  it.each([1, 1.4, 0.7])('finds all 120 findings and their photos at print scale %s', (k) => {
    const pages = report(many, { k });
    const { findings, warnings } = read(pages);
    expect(findings.map((f) => [f.num, f.description])).toEqual(many.map((e) => [e.num, e.desc.flat().join(' ')]));
    expect(warnings).toEqual([]);
    // The photo is at the same height on half of the pages: still a photo, not page furniture.
    expect(new Set(findings.map((f) => (f.region ? regionImages(pages, f.region).length : -1)))).toEqual(new Set([1]));
    expect(findings.map((f) => f.region!.start.page)).toEqual(many.map((_, i) => 32 + i * 2));
  });

  it('is not confused by template words inside a finding', () => {
    const tricky = [
      entry(1, { desc: [['יש', 'להשלים', 'את', 'הבדיקות'], ['שבוצעו', 'ברשימת', 'השערים']] }),
      entry(2, { desc: [['גידור', 'זמני'], ['תאור'], ['הליקוי', 'בתמונה']] }),
      entry(3, { desc: [['עד', '12.05.2030', 'יש'], ['לעדכן', 'תאריך', 'סיום']] }),
      entry(4),
    ];
    const { findings, warnings } = read(report(tricky, { perPage: 1 }));
    expect(findings.map((f) => f.description)).toEqual(tricky.map((e) => e.desc.flat().join(' ')));
    expect(findings.every((f) => f.region)).toBe(true);
    expect(findings[2].dueDate).toBe('01.03.2030');
    expect(warnings).toEqual([]);
  });

  it('places a finding that has no due date', () => {
    const { findings } = read(report([entry(1), entry(2, { due: undefined }), entry(3)]));
    expect(findings.map((f) => [f.dueDate, f.region?.start.page])).toEqual([['01.03.2030', 3], ['', 4], ['01.03.2030', 5]]);
  });

  it('adds a finding that the summary table left out, and says so', () => {
    const { findings, warnings } = read(report([entry(1), entry(2), entry(3)], { skipInSummary: [3] }));
    expect(findings.map((f) => [f.num, f.description, f.owner])).toEqual([1, 2, 3].map((n) => [n, entry(n).desc.flat().join(' '), 'ישראלי']));
    expect(warnings).toHaveLength(1);
  });

  it('keeps rows that open every page out of the page header', () => {
    const rows = (n: number) => [word(556, 103, String(n)), ...line(536, 103, ['תמרור', 'מספר', String(n)]), word(340, 103, 'גבוה')];
    const pages = buildLayout(
      Array.from({ length: 8 }, (_, i) => ({ page: i + 1, width: 595, height: 842, rotated: false, shapes: [], rawImages: [{ x: 270, y: 22, w: 56, h: 40 }], items: [...rows(i * 7 + 3), word(300, 820, `${i + 1} / 8`)] })),
    );
    expect(pages.map((p) => p.headerBottom)).toEqual(Array(8).fill(64));
    expect(pages.every((p) => p.footerTop > 800 && p.footerTop < 820)).toBe(true);
  });
});

describe('page footer', () => {
  it('is kept whole when the last page has no footer logo', () => {
    const pages = buildLayout(
      [1, 2, 3].map((n) => ({
        page: n, width: 595, height: 842, rotated: false, shapes: [],
        rawImages: [{ x: 270, y: 22, w: 56, h: 40 }, { x: 35, y: n === 3 ? 194 : 797, w: 28, h: 20 }],
        items: [...line(536, 103, ['שורה', 'אחרת', 'אבגדה'.slice(0, n + 2)]), ...line(560, n === 3 ? 205 : 808, ['הופק', 'על', 'ידי', 'חברת', 'הדוגמה']), word(298, 819, `${n} / 3`)],
      })),
    );
    expect(pages.map((p) => Math.round(p.footerTop))).toEqual([796, 796, 808]);
  });
});
