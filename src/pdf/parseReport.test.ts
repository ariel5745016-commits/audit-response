import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { parseReport, type ParsedReport } from './parseReport';
import { extractItems } from './extractItems';
import { buildLayout } from './layout';

// The sample is a real report, so both the PDF and the values expected from it stay outside this repository.
const SAMPLE = path.resolve(__dirname, '../../../sample.pdf');
const EXPECTED = path.resolve(__dirname, '../../../sample.expected.json');

interface Expected {
  header: Partial<ParsedReport['header']>;
  projectNameParts: string[];
  count: number;
  first: { startsWith: string; contains: string; dueDate: string; taskType: string };
  repeats: [num: number, dueDate: string, repeatCount: number][];
  tidied: [num: number, text: string][];
}

let r: ParsedReport;
let exp: Expected;

beforeAll(async () => {
  exp = JSON.parse(fs.readFileSync(EXPECTED, 'utf8'));
  const data = new Uint8Array(fs.readFileSync(SAMPLE));
  const doc = await getDocument({ data }).promise;
  r = parseReport(buildLayout(await extractItems(doc)));
}, 60000);

describe('parseReport on sample', () => {
  it('header', () => {
    expect(r.header).toMatchObject(exp.header);
    for (const part of exp.projectNameParts) expect(r.header.projectName).toContain(part);
  });

  it('findings are numbered in sequence', () => {
    expect(r.findings.map((f) => f.num)).toEqual(Array.from({ length: exp.count }, (_, i) => i + 1));
  });

  it('finding 1', () => {
    const f = r.findings[0];
    expect(f.description.startsWith(exp.first.startsWith)).toBe(true);
    expect(f.description).toContain(exp.first.contains);
    expect(f).toMatchObject({ dueDate: exp.first.dueDate, taskType: exp.first.taskType, repeatCount: 0, isRepeat: false });
  });

  it('repeats and dates', () => {
    expect(exp.repeats.length).toBeGreaterThan(0);
    for (const [n, d, c] of exp.repeats) {
      const f = r.findings[n - 1];
      expect([n, f.dueDate, f.repeatCount, f.isRepeat]).toEqual([n, d, c, true]);
    }
  });

  it('non-repeat findings have repeat 0', () => {
    const repeated = new Set(exp.repeats.map(([n]) => n));
    for (const f of r.findings) if (!repeated.has(f.num)) expect(f.repeatCount).toBe(0);
  });

  it('tidies punctuation artifacts', () => {
    expect(exp.tidied.length).toBeGreaterThan(0);
    for (const [n, text] of exp.tidied) expect(r.findings[n - 1].description).toContain(text);
  });

  it('every finding has a description', () => {
    for (const f of r.findings) expect(f.description.length).toBeGreaterThan(5);
  });
});
