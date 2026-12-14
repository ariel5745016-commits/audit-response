// The legacy build also runs on phones that are a few years old (before iOS 17.4 or Chrome 119).
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import type { ReportHeader } from '../model';
import { extractItems, type Progress } from './extractItems';
import { buildLayout, regionImages } from './layout';
import { locateTemplateFindings } from './detailRows';
import { firstReport, parseReport, type ParsedFinding } from './parseReport';
import { readKnownTemplate } from './templates';
import type { PageLayout, Region } from './types';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export interface LoadedFinding extends ParsedFinding { region?: Region; originals?: Blob[] }
export interface LoadedReport { header: ReportHeader; findings: LoadedFinding[]; warnings: string[]; scanned?: boolean }

async function withDoc<T>(file: Blob, fn: (doc: pdfjs.PDFDocumentProxy) => Promise<T>): Promise<T> {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  try {
    return await fn(doc);
  } finally {
    doc.destroy();
  }
}

const layoutOf = async (doc: pdfjs.PDFDocumentProxy, onProgress?: Progress) =>
  buildLayout(await extractItems(doc, pdfjs.OPS as unknown as Record<string, number>, onProgress));

export const readLayout = (file: Blob): Promise<PageLayout[]> => withDoc(file, (doc) => layoutOf(doc));

/** Read a report in one of the known templates. Unknown templates come back with no findings and go to the AI screen. */
export function parsePdfFile(file: Blob, onProgress: Progress = () => {}): Promise<LoadedReport> {
  // Reading the pages and then cutting out the auditor's photos take about the same time.
  const photos: Progress = (part) => onProgress(0.5 + part / 2);
  return withDoc(file, async (doc) => {
    const pages = await layoutOf(doc, (part) => onProgress(part / 2));
    const known = readKnownTemplate(pages);
    if (known) return { ...known, findings: await addOriginals(doc, pages, known.findings, photos) };
    const own = firstReport(pages);
    const { header, findings: summary } = parseReport(own);
    const { findings, warnings } = locateTemplateFindings(own, summary);
    if (own.length < pages.length) warnings.unshift('בקובץ יש יותר מדוח אחד, ונקרא רק הראשון. כדי לענות על כולם, העלה כל דוח כקובץ נפרד.');
    // Header fields are read by position too, so they are only guesses in an unknown template.
    if (!findings.length) {
      const letters = pages.reduce((n, p) => n + p.items.reduce((m, i) => m + (i.str.match(/\p{L}/gu)?.length ?? 0), 0), 0);
      // A scan may carry a few letters, such as a stamp added to every page.
      const scanned = letters < 30 * pages.length;
      return { header: { auditType: '', projectNumber: '', projectName: '', reportNumber: '', auditDate: '' }, findings: [], warnings: [], scanned };
    }
    return { header, findings: await addOriginals(doc, pages, findings, photos), warnings };
  });
}

/** Attach the auditor's photos to findings whose place in the document is known. */
export const attachOriginals = (file: Blob, pages: PageLayout[], findings: LoadedFinding[]) =>
  withDoc(file, (doc) => addOriginals(doc, pages, findings));

const SCALE = 2.5;

async function addOriginals(doc: pdfjs.PDFDocumentProxy, pages: PageLayout[], findings: LoadedFinding[], onProgress?: Progress) {
  const wanted = findings.map((f) => (f.region ? regionImages(pages, f.region) : []));
  const out: Blob[][] = wanted.map(() => []);
  const numbers = [...new Set(wanted.flat().map((r) => r.page))];
  for (const [done, n] of numbers.entries()) {
    onProgress?.(done / numbers.length);
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: SCALE });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvasContext: canvas.getContext('2d')!, viewport }).promise;
    for (const [i, rects] of wanted.entries())
      for (const r of rects) if (r.page === n) out[i].push(await crop(canvas, r.x * SCALE, r.y * SCALE, r.w * SCALE, r.h * SCALE));
    page.cleanup();
    canvas.width = canvas.height = 0; // release memory early on phones
  }
  return findings.map((f, i) => ({ ...f, originals: out[i] }));
}

/** Cut a photo out of the page and drop the white bars the template pads it with. */
async function crop(src: HTMLCanvasElement, fx: number, fy: number, fw: number, fh: number): Promise<Blob> {
  let x = Math.max(0, Math.round(fx));
  let y = Math.max(0, Math.round(fy));
  let w = Math.min(src.width - x, Math.round(fw));
  let h = Math.min(src.height - y, Math.round(fh));
  const { data } = src.getContext('2d')!.getImageData(x, y, w, h);
  const white = (i: number) => data[i] > 245 && data[i + 1] > 245 && data[i + 2] > 245;
  const rowBlank = (r: number) => {
    for (let c = 0; c < w; c += 3) if (!white((r * w + c) * 4)) return false;
    return true;
  };
  const colBlank = (c: number) => {
    for (let r = 0; r < h; r += 3) if (!white((r * w + c) * 4)) return false;
    return true;
  };
  let [t, b, l, r] = [0, h - 1, 0, w - 1];
  while (t < b && rowBlank(t)) t++;
  while (b > t && rowBlank(b)) b--;
  while (l < r && colBlank(l)) l++;
  while (r > l && colBlank(r)) r--;
  if (b - t > 20 && r - l > 20) [x, y, w, h] = [x + l, y + t, r - l + 1, b - t + 1];

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  out.getContext('2d')!.drawImage(src, x, y, w, h, 0, 0, w, h);
  return new Promise((res, rej) =>
    out.toBlob((blob) => (blob ? res(blob) : rej(new Error('toBlob failed'))), 'image/jpeg', 0.85),
  );
}
