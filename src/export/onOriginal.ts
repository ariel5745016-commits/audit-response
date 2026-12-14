import { PDFDocument, rgb, type PDFEmbeddedPage, type PDFImage, type PDFPage } from '@cantoo/pdf-lib';
import { STATUS_LABEL, type Finding, type FindingResponse, type Report, type Status } from '../model';
import { resizeImage } from '../image';
import { readLayout } from '../pdf/loadPdf';
import { snapRegion } from '../pdf/layout';
import type { PageLayout, Rect } from '../pdf/types';
import { el, esc, fmtIso, paint, renderPages, waitImages } from './exportPdf';
import { boxBelow, boxInArea, contentEnd, cutPage, freeAreas, PAD, type Box } from './plan';

const PX = 96 / 72; // CSS px per PDF point
const MARGIN = 36;
const SPACE = 8;
const TOP_GAP = 14; // between the page header and content moved to a new page
const COLORS: Record<Status | 'none', [string, ReturnType<typeof rgb>, ReturnType<typeof rgb>]> = {
  done: ['#2e9e52', rgb(0.18, 0.62, 0.32), rgb(0.95, 0.985, 0.96)],
  partial: ['#c97a00', rgb(0.88, 0.54, 0), rgb(1, 0.98, 0.94)],
  notdone: ['#d23b3b', rgb(0.82, 0.23, 0.23), rgb(1, 0.965, 0.965)],
  none: ['#5d6b7a', rgb(0.54, 0.59, 0.64), rgb(0.97, 0.975, 0.98)],
};

export const isAnswered = (r?: FindingResponse): r is FindingResponse =>
  !!r && !!(r.status || r.note.trim() || r.photos.length);

interface Head { image: PDFImage; w: number; h: number }
interface Answer { finding: Finding; resp: FindingResponse; photos: PDFImage[]; ratios: number[] }

/** Render title, status and note through the browser, which shapes Hebrew correctly. */
async function renderHead(doc: PDFDocument, a: Answer, widthPt: number): Promise<Head> {
  const st = a.resp.status;
  const color = COLORS[st ?? 'none'][0];
  const node = el(`
    <div class="xa-head" dir="rtl" lang="he" style="width:${widthPt * PX}px">
      <div class="xa-line">
        <span class="xa-title">מענה לממצא ${a.finding.num}</span>
        ${st ? `<span class="xa-status" style="color:${color};border-color:${color}">${STATUS_LABEL[st]}</span>` : ''}
        <span class="xa-date">${esc(fmtIso(a.resp.answeredAt))}</span>
      </div>
      ${a.resp.note.trim() ? `<div class="xa-note">${esc(a.resp.note.trim())}</div>` : ''}
    </div>`);
  const root = el('<div class="xp-root"></div>');
  root.appendChild(node);
  document.body.appendChild(root);
  try {
    await waitImages(root);
    const canvas = await paint(node, 3, null);
    const image = await doc.embedPng(canvas.toDataURL('image/png'));
    return { image, w: widthPt, h: (widthPt * canvas.height) / canvas.width };
  } finally {
    root.remove();
  }
}

/** x/y are the box's top-left corner, measured from the page's top-left corner. */
function drawAnswer(page: PDFPage, origin: { x: number; top: number }, x: number, y: number, box: Box, head: Head, a: Answer) {
  const [, line, fill] = COLORS[a.resp.status ?? 'none'];
  const left = origin.x + x;
  const up = (yy: number, h: number) => origin.top - y - yy - h;
  page.drawRectangle({ x: left, y: up(0, box.h), width: box.w, height: box.h, color: fill, borderColor: line, borderWidth: 0.8 });
  page.drawRectangle({ x: left + box.w - 3, y: up(0, box.h), width: 3, height: box.h, color: line });
  page.drawImage(head.image, { x: left + PAD, y: up(PAD, head.h), width: head.w, height: head.h });
  box.photos.forEach((r, i) => page.drawImage(a.photos[i], { x: left + r.x, y: up(r.y, r.h), width: r.w, height: r.h }));
}

/**
 * Write the answers onto the original PDF: next to the auditor's photo when there is room there,
 * otherwise in a box right below the finding, pushing the rest of the page down.
 */
export async function exportOnOriginal(r: Report, source: Blob, onProgress: (done: number, total: number) => void = () => {}): Promise<Blob> {
  const pages = await readLayout(source);
  const doc = await PDFDocument.load(await source.arrayBuffer(), { updateMetadata: false, password: '' });
  const docPages = doc.getPages();
  const originOf = (p: PDFPage) => {
    const b = p.getCropBox();
    return { x: b.x, top: b.y + b.height };
  };

  const placed: Finding[] = [];
  const loose: Finding[] = [];
  const findings = r.findings.map((f) => ({ ...f, region: f.region && snapRegion(pages, f.region) }));
  for (const f of findings) {
    if (!isAnswered(r.responses[f.id])) continue;
    const end = f.region && contentEnd(pages, f.region);
    (end && pages[end.page - 1].editable ? placed : loose).push(f);
  }

  const taken = new Map<number, Rect[]>();
  const overlays: { page: number; x: number; y: number; box: Box; head: Head; answer: Answer }[] = [];
  const below: { page: number; y: number; box: Box; head: Head; answer: Answer }[] = [];
  for (const [n, f] of placed.entries()) {
    onProgress(n, placed.length);
    const resp = r.responses[f.id];
    const photos: PDFImage[] = [];
    for (const p of resp.photos) photos.push(await doc.embedJpg(await (await resizeImage(p.blob, 1100)).arrayBuffer()));
    const answer: Answer = { finding: f, resp, photos, ratios: photos.map((i) => i.width / i.height) };

    let done = false;
    for (const area of freeAreas(pages, f.region!, taken)) {
      const head = await renderHead(doc, answer, area.w - 2 * PAD);
      const box = boxInArea(area.w, area.h, head.h, answer.ratios);
      if (!box) continue;
      overlays.push({ page: area.page, x: area.x, y: area.y, box, head, answer });
      taken.set(area.page, [...(taken.get(area.page) ?? []), { x: area.x, y: area.y, w: box.w, h: box.h }]);
      done = true;
      break;
    }
    if (done) continue;
    const at = contentEnd(pages, f.region!);
    const p = pages[at.page - 1];
    // Line the box up with the right edge of the page's own content.
    const edges = [...p.images.map((i) => i.x + i.w), ...p.items.filter((i) => i.str.trim() && i.y > p.headerBottom && i.y < p.footerTop).map((i) => i.x + i.w)];
    const right = Math.min(p.width - MARGIN, Math.max(p.width * 0.8, ...edges));
    const w = right - MARGIN;
    const head = await renderHead(doc, answer, w - 2 * PAD);
    below.push({ ...at, box: boxBelow(w, head.h, answer.ratios, p.footerTop - p.headerBottom - 2 * TOP_GAP), head, answer });
  }

  const starts = (n: number) => findings.flatMap((f) => (f.region?.start.page === n ? [f.region.start.y] : []));
  // Back to front, so page indexes of the pages still to process stay valid.
  for (const p of [...pages].reverse()) {
    const own = overlays.filter((o) => o.page === p.page);
    const inserts = below.filter((b) => b.page === p.page);
    const page = docPages[p.page - 1];
    if (!inserts.length) {
      for (const o of own) drawAnswer(page, originOf(page), o.x, o.y, o.box, o.head, o.answer);
      continue;
    }
    // An answer drawn beside a photo may reach below the last original content.
    const layout = { ...p, images: [...p.images, ...own.map((o) => ({ x: o.x, y: o.y, w: o.box.w, h: o.box.h }))] };
    const segments = cutPage(layout, starts(p.page), inserts.map((b, index) => ({ index, y: b.y })));
    await rebuildPage(doc, page, p, segments, inserts, own);
  }

  // Summary in front; answers that have no place in the original at the end.
  const { pdf, summaryPages } = await renderPages(r, { details: loose, detailsTitle: 'מענים נוספים', pageNumbers: false });
  const extra = await PDFDocument.load(pdf.output('arraybuffer'));
  const copies = await doc.copyPages(extra, extra.getPageIndices());
  copies.slice(summaryPages).forEach((c) => doc.addPage(c));
  copies.slice(0, summaryPages).forEach((c, i) => doc.insertPage(i, c));
  doc.setTitle(`מענה לדוח ${r.header.reportNumber}`.trim());
  return new Blob([(await doc.save()) as BlobPart], { type: 'application/pdf' });

  async function rebuildPage(
    d: PDFDocument, page: PDFPage, p: PageLayout, segments: ReturnType<typeof cutPage>,
    inserts: typeof below, own: typeof overlays,
  ) {
    const o = originOf(page);
    const bands: [number, number][] = segments.map((s) => [s.from, s.to]);
    const hasHead = p.headerBottom > 0;
    const hasFoot = p.footerTop < p.height;
    if (hasHead) bands.push([0, p.headerBottom]);
    if (hasFoot) bands.push([p.footerTop + 1, p.height]); // one point of air, so cut text does not show twice
    const slices = await d.embedPages(
      bands.map(() => page),
      bands.map(([a, b]) => ({ left: o.x, right: o.x + p.width, bottom: o.top - b, top: o.top - a })),
    );
    const foot = hasFoot ? slices[slices.length - 1] : undefined;
    const headSlice = hasHead ? slices[segments.length] : undefined;
    const index = d.getPages().indexOf(page);
    const origin = { x: 0, top: p.height };
    const bodyTop = hasHead ? p.headerBottom : 20;
    const bodyBottom = hasFoot ? p.footerTop : p.height - 20;

    let count = 0;
    let cur!: PDFPage;
    let y = 0;
    const put = (s: PDFEmbeddedPage, at: number) => cur.drawPage(s, { x: 0, y: p.height - at - s.height });
    const fresh = () => {
      cur = d.insertPage(index + ++count, [p.width, p.height]);
      if (headSlice) put(headSlice, 0);
      if (foot) put(foot, p.footerTop + 1);
      y = bodyTop + TOP_GAP;
    };
    fresh();
    y = bodyTop; // the first segment keeps its original position
    const answersH = (s: (typeof segments)[number]) => s.inserts.reduce((n, i) => n + inserts[i].box.h + SPACE, 0);

    segments.forEach((s, i) => {
      const h = s.blank ? Math.min(SPACE, s.to - s.from) : s.to - s.from;
      // Keep a finding together with its answer when one page can hold both.
      const whole = h + answersH(s);
      const need = whole <= bodyBottom - bodyTop - TOP_GAP ? whole : h;
      if (y + need > bodyBottom + 0.5 && y > bodyTop + TOP_GAP) fresh();
      if (!s.blank) {
        put(slices[i], y);
        for (const v of own)
          if (v.y >= s.from - 1 && v.y < s.to) drawAnswer(cur, origin, v.x, y + v.y - s.from, v.box, v.head, v.answer);
      }
      if (!(s.blank && y <= bodyTop + TOP_GAP)) y += h;
      for (const k of s.inserts) {
        const b = inserts[k];
        if (y + b.box.h > bodyBottom + 0.5) fresh();
        drawAnswer(cur, origin, MARGIN, y, b.box, b.head, b.answer);
        y += b.box.h + SPACE;
      }
    });
    d.removePage(index);
  }
}
