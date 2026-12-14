import { describe, it, expect } from 'vitest';
import { toReadingOrder } from './extractItems';
import { borderBelow, contentEnd, snapRegion } from './layout';
import { parseReport, tidyHebrew } from './parseReport';
import { freeAreas } from '../export/plan';
import type { PageLayout, TextItem } from './types';

const t = (x: number, y: number, str: string, w = 40): TextItem => ({ x, y, w, str });
const page = (over: Partial<PageLayout>): PageLayout => ({
  page: 1, width: 595, height: 842, items: [], images: [], shapes: [], borders: [], headerBottom: 60, footerTop: 800, editable: true, ...over,
});

describe('Hebrew text repair', () => {
  it('puts digit-and-punctuation runs back in reading order', () => {
    expect(['.1', '.4200', '- 555', '.(2030', '222 + 111'].map(toReadingOrder)).toEqual(['1.', '4200.', '555 -', '2030(.', '111 + 222']);
  });
  it('leaves dates, phones, decimals and words alone', () => {
    for (const s of ['01.11.2026', '24/11/26', '03-1234567', '12.5%', '83%', 'LINE 11-12', '---']) expect(toReadingOrder(s)).toBe(s);
  });
  it('repairs mirrored brackets and spaced acronyms', () => {
    expect(tidyHebrew(') תקנות עבודה 2025( .')).toBe('(תקנות עבודה 2025).');
    expect(tidyHebrew('הנ " ל , עפ " י (א)')).toBe('הנ"ל, עפ"י (א)');
    expect(tidyHebrew('שלט " עצור " בצומת')).toBe('שלט " עצור " בצומת');
  });
});

describe('summary table', () => {
  const head = [
    t(500, 165, 'מספר', 24), t(456, 165, 'סוג', 14), t(387, 165, 'אחראי', 27), t(329, 165, 'תיאור', 24), t(300, 165, 'הליקוי', 26),
    t(252, 165, 'תאריך', 27), t(196, 165, 'האם', 18), t(117, 165, 'מספר', 24), t(242, 177, 'נדרש', 22),
  ];
  const row = (y: number, n: number) => [t(509, y, String(n), 5), t(230, y, '01.02.2030', 47)];
  it('keeps the first finding when it repeats a heading word, and the order of a row split between pages', () => {
    const { findings } = parseReport([
      page({ items: [...head, ...row(212, 1), t(330, 212, 'נדרש'), t(330, 223, 'לנקות'), ...row(700, 2), t(330, 700, 'ראשון'), t(330, 712, 'שני')] }),
      page({ page: 2, items: [t(330, 140, 'שלישי'), ...row(200, 3), t(330, 200, 'אחר')] }),
    ]);
    expect(findings.map((f) => [f.num, f.description])).toEqual([[1, 'נדרש לנקות'], [2, 'ראשון שני שלישי'], [3, 'אחר']]);
  });
});

describe('cutting at table borders', () => {
  const p = page({ items: [t(400, 200, 'ממצא'), t(400, 250, 'הבא')], borders: [185, 216, 235] });
  it('moves the start up to the border of the row, not past other text', () => {
    expect(snapRegion([p], { start: { page: 1, y: 189 }, end: { page: 1, y: 239 } })).toEqual({ start: { page: 1, y: 185 }, end: { page: 1, y: 235 } });
  });
  it('ends at the border below the content and never inside the next finding', () => {
    expect(borderBelow(p, 204)).toBe(216);
    const tight = page({ items: [t(400, 200, 'ממצא'), t(400, 212, 'הבא')] });
    expect(contentEnd([tight], { start: { page: 1, y: 189 }, end: { page: 1, y: 201 } }).y).toBeLessThanOrEqual(201);
  });
  it('keeps a frame whole when the next one starts right below it', () => {
    const q = page({
      items: [t(400, 200, 'ממצא'), t(400, 240, 'הבא')],
      shapes: [{ x: 30, y: 180, w: 500, h: 36 }, { x: 30, y: 222, w: 500, h: 60 }],
      borders: [180, 216, 222, 282],
    });
    expect(snapRegion([q], { start: { page: 1, y: 189 }, end: { page: 1, y: 229 } }).end.y).toBe(219);
    expect(borderBelow(q, 204)).toBeGreaterThan(216);
    expect(borderBelow(q, 204)).toBeLessThan(222);
  });
  it('cuts between the lines when two findings are set tightly', () => {
    const q = page({ items: [t(400, 614, 'סוף'), t(400, 626, 'התחלה')] });
    const { y } = snapRegion([q], { start: { page: 1, y: 615 }, end: { page: 1, y: 700 } }).start;
    expect(y).toBeGreaterThan(616);
    expect(y).toBeLessThan(619);
  });
  it('does not place an answer across a column border', () => {
    const region = { start: { page: 1, y: 100 }, end: { page: 1, y: 400 } };
    const images = [{ x: 60, y: 120, w: 80, h: 60 }];
    expect(freeAreas([page({ images })], region, new Map())).toHaveLength(1);
    expect(freeAreas([page({ images, shapes: [{ x: 300, y: 80, w: 1, h: 300 }] })], region, new Map())).toHaveLength(0);
    expect(freeAreas([page({ images, shapes: [{ x: 30, y: 80, w: 540, h: 360 }] })], region, new Map())).toHaveLength(1); // inside a frame
  });
});
