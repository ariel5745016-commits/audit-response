import type { PageItems } from './types';

// Minimal structural type so both the browser and node pdf.js builds fit.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
interface Doc { numPages: number; getPage(n: number): Promise<any> }

export async function extractItems(doc: Doc, maxPages = doc.numPages): Promise<PageItems[]> {
  const out: PageItems[] = [];
  for (let n = 1; n <= Math.min(doc.numPages, maxPages); n++) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    out.push({
      page: n,
      width: vp.width,
      height: vp.height,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      items: (tc.items as any[])
        .filter((i) => typeof i.str === 'string')
        .map((i) => ({ x: i.transform[4], y: vp.height - i.transform[5], w: i.width, str: i.str })),
    });
  }
  return out;
}
