import { describe, it, expect } from 'vitest';
import { readKnownTemplate } from './templates';
import type { PageLayout, TextItem } from './types';

/** Text whose right edge is at `right`, as Hebrew columns are aligned. */
const r = (right: number, y: number, str: string, w = str.length * 4): TextItem => ({ x: right - w, y, w, str });
const page = (n: number, items: TextItem[]): PageLayout => ({
  page: n, width: 595, height: 842, items, images: [], shapes: [], borders: [], headerBottom: n === 1 ? 0 : 60, footerTop: 790, editable: true,
});

describe('severity table template', () => {
  const heading = (y: number) => [r(565, y, '#', 6), r(539, y, 'סעיף'), r(364, y, 'חומרה'), r(286, y, 'ממצאים')];
  const ok = (y: number, n: number) => [
    r(562, y, String(n), 6), r(536, y, 'סדר וניקיון'), r(362, y, 'נבדק ונמצא'), r(362, y + 15, 'תקין'), r(284, y, 'תיאור הממצא:', 65), r(213, y, 'תקין'),
  ];
  const bad = (y: number, n: number, due: string) => [
    r(562, y, String(n), 6), r(536, y, 'תמרור'), r(362, y, 'גבוה'),
    r(284, y, 'תיאור הממצא:', 65), r(213, y, 'ברחוב האלון להחליף', 90), r(284, y + 15, 'שלט שבור .', 60),
    r(268, y + 80, 'לטיפול:', 34), r(187, y + 80, 'אחריות:', 36), r(146, y + 80, 'דנה', 16), r(103, y + 80, 'לו"ז לביצוע:', 55),
    r(284, y + 96, 'מנהל עבודה', 55), r(204, y + 96, 'כהן', 20), r(119, y + 96, due, 42),
  ];
  const intro = (high: number) => [
    r(565, 80, 'ביקורת בטיחות בתנועה'), r(565, 134, 'פרטים:'), r(568, 183, 'תאריך ביצוע: 05/02/30', 110),
    r(568, 205, 'שם האתר: רחוב האלון מקטע 7', 150), r(565, 234, 'סיכום ממצאים:'),
    r(553, 267, 'נבדק ונמצא תקין: 2', 83), r(435, 267, `בינוני: 0`, 33), r(367, 267, `גבוה: ${high}`, 32),
  ];
  const pages = (high: number) => [
    page(1, [...intro(high), ...heading(301), r(565, 322, 'פירוט סעיפים'), ...ok(346, 1), ...bad(390, 2, '07/02/30')]),
    page(2, [...heading(80), ...bad(103, 3, 'לטיפול מיידי!'), ...ok(260, 4), r(565, 320, 'הערות:')]),
  ];

  it('reads the header and only the rows that need treatment', () => {
    const got = readKnownTemplate(pages(2))!;
    expect(got.header).toEqual({ auditType: 'ביקורת בטיחות בתנועה', projectNumber: '', projectName: 'רחוב האלון מקטע 7', reportNumber: '', auditDate: '05.02.2030' });
    expect(got.findings.map((f) => [f.num, f.description, f.owner, f.dueDate])).toEqual([
      [2, 'ברחוב האלון להחליף שלט שבור.', 'דנה כהן', '07.02.2030'],
      [3, 'ברחוב האלון להחליף שלט שבור.', 'דנה כהן', 'מיידי'],
    ]);
    expect(got.warnings).toEqual([]);
  });
  it('ties each finding to its own rows', () => {
    const [a, b] = readKnownTemplate(pages(2))!.findings;
    expect([a.region!.start.page, b.region!.start.page, b.region!.end.page]).toEqual([1, 2, 2]);
    expect(b.region!.start.y).toBeLessThan(103);
    expect(b.region!.end.y).toBeGreaterThan(200);
    expect(b.region!.end.y).toBeLessThan(260);
  });
  it('warns when the report declares another number of findings', () => {
    expect(readKnownTemplate(pages(3))!.warnings).toEqual(['בדוח רשומים 3 ממצאים, אבל זוהו 2.']);
  });
});

describe('task card template', () => {
  const card = (y: number, sec: string, parts: [string, string][]) => [
    r(552, y, `סעיף ${sec}`, 29), r(516, y, 'כותרת הסעיף', 47), r(77, y + 4, 'משימה פתוחה', 40), r(554, y + 9, 'נוצר על ידי:', 34), r(518, y + 9, '05/02/2030 07:00 | דנה', 83),
    ...parts.flatMap(([label, text], i) => [r(544, y + 34 + i * 30, label, 40), r(544, y + 46 + i * 30, text, 200)]),
    r(554, y + 110, 'תיעוד מצולם )1(', 48), r(479, y + 220, 'תמונה #1', 24),
  ];
  const check = (y: number, sec: string, state: string) => [r(555, y, sec, 11), r(521, y, 'נושא לבדיקה', 60), r(88, y, state, 30)];
  const section = (y: number, n: string) => [r(560, y, n, 5), r(548, y, 'מעקות', 30), r(76, y, 'ליקוי 1 מתוך 2', 40), r(552, y + 19, '#', 5), r(522, y + 19, 'נושא', 15), r(82, y + 19, 'סטטוס', 19)];
  const pages = (tasks: number) => [
    page(1, [
      r(571, 27, 'Safety', 28), r(391, 78, 'בקרת בטיחות באתר', 187), r(403, 102, 'דוח מלא | גרסת דוח: 12 | תאריך ביקורת: 05/02/2030', 211),
      r(463, 158, 'שם הפרוייקט', 38), r(310, 158, 'מזמין העבודה', 40), r(82, 158, 'חברה מפקחת', 40),
      r(530, 176, 'שדרות האלון מקטע 7', 173), r(305, 176, 'עיריית הדוגמה', 30), r(573, 228, 'יוצר הדוח', 44),
      r(534, 373, 'סה"כ סעיפים שנבדקו', 55), r(110, 373, 'ממצאים ומשימות', 43), r(514, 386, '30', 15), r(92, 386, String(tasks), 7),
    ]),
    page(2, [...section(90, '3'), ...check(130, '3.1', '✔ תקין'), ...check(150, '3.8', '✖ לא תקין'), ...check(170, '3.9', '✖ לא תקין'),
      ...card(200, '3.8', [['תיאור הליקוי', 'נצפו אלמנטים בכביש'], ['הערות הבודק', 'נדרש לפנותם']]), ...section(500, '4'), ...check(540, '4.1', '✖ לא תקין')]),
    page(3, [...card(80, '4.1', [['הערות הבודק', 'נדרש לנקות']]), r(573, 400, 'הערות', 30), r(573, 420, 'דוח זה אינו מכסה את כלל ההיבטים', 200)]),
  ];

  it('reads the header and one finding per task card', () => {
    const got = readKnownTemplate(pages(2))!;
    expect(got.header).toEqual({ auditType: 'בקרת בטיחות באתר', projectNumber: '', projectName: 'שדרות האלון מקטע 7', reportNumber: '12', auditDate: '05.02.2030' });
    expect(got.findings.map((f) => [f.num, f.description])).toEqual([
      [1, 'סעיף 3.8 כותרת הסעיף: נצפו אלמנטים בכביש. נדרש לפנותם'],
      [2, 'סעיף 4.1 כותרת הסעיף: נדרש לנקות'],
    ]);
  });
  it('ends a card before the next section or the closing notes', () => {
    const [a, b] = readKnownTemplate(pages(2))!.findings;
    expect(a.region!.end).toMatchObject({ page: 2 });
    expect(a.region!.end.y).toBeGreaterThan(420);
    expect(a.region!.end.y).toBeLessThan(500);
    expect(b.region!.end.y).toBeLessThan(400);
  });
  it('tells about failed checks that have no card, and about a wrong count', () => {
    expect(readKnownTemplate(pages(2))!.warnings).toEqual(['סעיף 3.9 (נושא לבדיקה) מסומן "לא תקין" בלי פירוט, ולכן לא נוסף כממצא.']);
    expect(readKnownTemplate(pages(5))!.warnings[0]).toBe('בדוח רשומים 5 ממצאים, אבל זוהו 2.');
  });
});

it('leaves other reports to the next reader', () => {
  expect(readKnownTemplate([page(1, [r(500, 80, 'דוח פיקוח שבועי'), r(500, 120, 'סעיף 3.8 במפרט מחייב גידור')])])).toBeNull();
});
