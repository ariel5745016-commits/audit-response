import { describe, it, expect } from 'vitest';
import { askGemini, buildLines, buildPrompt, interpret, maskContacts } from './readWithAi';
import { contentEnd, regionImages } from '../pdf/layout';
import type { PageLayout } from '../pdf/types';

const line = (y: number, str: string) => ({ x: 400, y, w: 100, str });
const photo = (y: number) => ({ x: 300, y, w: 120, h: 90 });
const page = (n: number, items: PageLayout['items'], images: PageLayout['images']): PageLayout => ({
  page: n, width: 595, height: 842, items, images, headerBottom: 0, footerTop: 842, editable: true, shapes: [], borders: [],
});
const pages = [
  page(1, [line(50, 'דוח סיור 77 טלפון 050-1234567'), line(100, 'ליקוי א פיגום ללא מעקה'), line(115, 'לביצוע עד 05.12.2026'), line(300, 'ליקוי ב כבל חשמל במעבר')], [photo(130)]),
  page(2, [line(200, 'סעיפים תקינים')], [photo(60), photo(300)]),
];
const lines = buildLines(pages);
const answer = (findings: object[]) => JSON.stringify({ header: { reportNumber: '77' }, findings });

describe('reading an unknown report with AI', () => {
  it('hides ID numbers', () => {
    expect(maskContacts('ישראל ישראלי | ת.ז: 012345678')).toBe('ישראל ישראלי | ת.ז: [ת.ז]');
    expect(maskContacts('תוכנית 312345678')).toBe('תוכנית 312345678');
  });

  it('numbers the lines and hides contact details', () => {
    expect(lines.map((l) => l.id)).toEqual([1, 2, 3, 4, 5]);
    const prompt = buildPrompt(lines);
    expect(prompt).toContain('[2] ליקוי א פיגום ללא מעקה');
    expect(prompt).not.toContain('050-1234567');
    expect(maskContacts('דוח 00123456 a.b@c.co.il 03-1234567 01.02.2030')).toBe('דוח 00123456 [מייל] [טלפון] 01.02.2030');
  });

  it('ties findings to their photos by line numbers, across pages', () => {
    const { header, findings } = interpret(
      answer([
        { num: 1, description: 'פיגום ללא מעקה', dueDate: '05.12.2026', startLine: 2, endLine: 3 },
        { num: 2, description: 'כבל חשמל במעבר', repeatCount: 2, startLine: 4, endLine: 4 },
      ]),
      lines, pages,
    );
    expect(header.reportNumber).toBe('77');
    expect(findings.map((f) => regionImages(pages, f.region!).map((i) => [i.page, i.y]))).toEqual([[[1, 130]], [[2, 60]]]);
    expect(contentEnd(pages, findings[1].region!)).toEqual({ page: 2, y: 160 });
    expect(findings[1]).toMatchObject({ isRepeat: true, repeatCount: 2, dueDate: '' });
  });

  it('survives wrong line numbers, duplicate numbers and empty findings', () => {
    const { findings } = interpret(
      '```json\n' + answer([
        { num: 1, description: 'ראשון', startLine: 2, endLine: 5 },
        { num: 1, description: 'שני', startLine: 4, endLine: 999 },
        { num: 3, description: 'בלי מיקום', startLine: 999, endLine: 999 },
        { num: 4, description: ' ' },
      ]) + '\n```',
      lines, pages,
    );
    expect(findings.map((f) => f.num)).toEqual([1, 2, 3]);
    expect(findings[0].region!.end).toEqual(findings[1].region!.start); // clipped at the next finding
    expect(findings[2].region).toBeUndefined();
  });

  it('falls back to the next model and explains failures', async () => {
    const reply = (status: number, body: object) => new Response(JSON.stringify(body), { status });
    const ok = reply(200, { candidates: [{ content: { parts: [{ text: 'x', thought: true }, { text: '{}' }] } }] });
    const queue = [reply(404, {}), ok];
    expect(await askGemini('k', 'p', async () => queue.shift()!)).toBe('{}');
    await expect(askGemini('k', 'p', async () => reply(429, {}))).rejects.toThrow('המכסה');
    await expect(askGemini('k', 'p', async () => reply(400, { error: { message: 'API key not valid.' } }))).rejects.toThrow('מפתח');
    await expect(askGemini('k', 'p', async () => { throw new TypeError('offline'); })).rejects.toThrow('חיבור');
  });
});
