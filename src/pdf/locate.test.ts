import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { parseReport } from './parseReport';
import { extractItems } from './extractItems';
import { buildLayout, contentEnd, regionImages } from './layout';
import { locateTemplateFindings } from './detailRows';
import type { PageLayout, Region } from './types';

const SAMPLE = path.resolve(__dirname, '../../../sample.pdf');
let pages: PageLayout[];
let regions: (Region | undefined)[];

beforeAll(async () => {
  const doc = await getDocument({ data: new Uint8Array(fs.readFileSync(SAMPLE)) }).promise;
  const raw = await extractItems(doc, OPS as unknown as Record<string, number>);
  pages = buildLayout(raw);
  regions = locateTemplateFindings(pages, parseReport(pages).findings).findings.map((f) => f.region);
}, 60000);

describe('locating findings on the original pages', () => {
  it('detects the repeating page header and footer', () => {
    for (const p of pages.slice(1)) {
      expect(p.headerBottom).toBeGreaterThan(85);
      expect(p.headerBottom).toBeLessThan(105);
      expect(Math.round(p.footerTop)).toBe(743); // the footer graphic starts at 744
    }
  });

  it('finds every finding that appears in the body of the report', () => {
    // Finding 10 exists only in the summary table of the sample.
    expect(regions.flatMap((r, i) => (r ? [] : [i + 1]))).toEqual([10]);
    // Findings 2 and 3 are the same text, printed once in the body.
    expect(regions[1]).toEqual(regions[2]);
  });

  it('assigns each original photo to the right finding', () => {
    const got = regions.flatMap((r, i) =>
      r ? [[i + 1, r.start.page, regionImages(pages, r).length, contentEnd(pages, r).page]] : [],
    );
    // [finding, starts on page, photos, ends on page] - checked by eye against the sample.
    expect(got).toEqual([
      [1, 8, 1, 9], [2, 12, 2, 12], [3, 12, 2, 12], [4, 13, 3, 14], [5, 6, 1, 6], [6, 7, 2, 7], [7, 7, 1, 7],
      [8, 9, 1, 9], [9, 9, 1, 10], [11, 10, 1, 10], [12, 7, 1, 8], [13, 14, 5, 15], [14, 16, 2, 16],
      [15, 10, 1, 11], [16, 11, 1, 11],
    ]);
  });

  it('leaves no checklist photo without a finding', () => {
    const all = pages.slice(5, 16).reduce((n, p) => n + p.images.length, 0);
    const unique = new Set(regions.flatMap((r) => (r ? regionImages(pages, r) : [])).map((i) => `${i.page}/${i.x}/${i.y}`));
    expect(unique.size).toBe(all);
  });
});
