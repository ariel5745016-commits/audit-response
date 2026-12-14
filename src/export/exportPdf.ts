import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import { STATUS_LABEL, formatDate, summarize, type Finding, type Report } from '../model';
import { blobToDataUrl } from '../image';
import './export.css';

// A4 at 96 dpi.
const PAGE_W = 794;
const PAGE_H = 1123;
const PAD = 40;

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The summary column is narrow and a row cannot cross pages; the whole note is written beside the finding. */
const shortNote = (note: string) => (note.length > 300 ? `${note.slice(0, 270).trimEnd()}… (ההמשך במענה לממצא)` : note);

export const fmtIso = (iso?: string) => (iso ? formatDate(new Date(iso)) : '');

export function el(html: string): HTMLElement {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
}

function pageHeader(r: Report) {
  const h = r.header;
  return `
    <div class="xp-header">
      <div class="xp-h1">${h.auditType ? `${esc(h.auditType)} – ` : ''}מענה לממצאים</div>
      <div class="xp-h2"><span dir="ltr">${esc(h.projectNumber)}</span> ${esc(h.projectName)}</div>
      ${h.reportNumber ? `<div class="xp-h3">מספר דיווח- ${esc(h.reportNumber)}</div>` : ''}
    </div>`;
}

interface ExportOptions {
  /** Findings that get a detail card. */
  details: Finding[];
  detailsTitle: string;
  /** Off when the pages are merged into a longer document with its own order. */
  pageNumbers: boolean;
}

/** Build the flowing list of blocks; the paginator packs them into A4 pages. */
async function buildBlocks(r: Report, opts: ExportOptions): Promise<{ blocks: HTMLElement[]; tableHead: string }> {
  const s = summarize(r);
  const today = formatDate(new Date());
  const blocks: HTMLElement[] = [];

  blocks.push(
    el(`
    <div class="xp-block">
      <table class="xp-details">
        <tr>
          <th>תאריך ביצוע המבדק</th><td>${esc(r.header.auditDate)}</td>
          <th>תאריך הפקת המענה</th><td>${today}</td>
          <th>מספר ממצאים</th><td>${s.total}</td>
        </tr>
      </table>
    </div>`),
  );

  blocks.push(
    el(`
    <div class="xp-block">
      <div class="xp-section">סיכום</div>
      <table class="xp-summary">
        <tr>
          <td class="done"><b>${s.done}</b><span>טופל</span></td>
          <td class="partial"><b>${s.partial}</b><span>טופל חלקית</span></td>
          <td class="notdone"><b>${s.notdone}</b><span>לא טופל</span></td>
          <td class="none"><b>${s.none}</b><span>ללא מענה</span></td>
        </tr>
      </table>
    </div>`),
  );

  blocks.push(el(`<div class="xp-block"><div class="xp-section">טבלת ממצאים מרכזת</div></div>`));

  const tableHead = `
    <table class="xp-table"><colgroup>
      <col style="width:44px"><col><col style="width:86px"><col style="width:52px"><col style="width:84px"><col style="width:150px">
    </colgroup><thead><tr>
      <th>מספר</th><th>תיאור הליקוי</th><th>תאריך סיום נדרש</th><th>ליקוי חוזר</th><th>סטטוס</th><th>הערה</th>
    </tr></thead></table>`;

  for (const f of r.findings) {
    const resp = r.responses[f.id];
    const st = resp?.status;
    blocks.push(
      el(`
      <div class="xp-block xp-row" data-table="1">
        <table class="xp-table"><colgroup>
          <col style="width:44px"><col><col style="width:86px"><col style="width:52px"><col style="width:84px"><col style="width:150px">
        </colgroup><tr>
          <td class="c">${f.num}</td>
          <td>${esc(f.description)}</td>
          <td class="c">${esc(f.dueDate)}</td>
          <td class="c">${f.isRepeat ? `כן (${f.repeatCount})` : 'לא'}</td>
          <td class="c st ${st ?? 'none'}">${st ? STATUS_LABEL[st] : 'ללא מענה'}</td>
          <td class="xp-note">${esc(shortNote(resp?.note ?? ''))}</td>
        </tr></table>
      </div>`),
    );
  }

  // Detail blocks: one per finding, with photos.
  let first = true;
  for (const f of opts.details) {
    const resp = r.responses[f.id];
    const st = resp?.status;
    const photos = await Promise.all((resp?.photos ?? []).map((p) => blobToDataUrl(p.blob)));
    const detail = el(`
      <div class="xp-block xp-detail" ${first ? 'data-newpage="1"' : ''}>
        ${first ? `<div class="xp-section">${esc(opts.detailsTitle)}</div>` : ''}
        <div class="xp-card ${st ?? 'none'}">
          <div class="xp-card-head">
            <span class="xp-num">ממצא ${f.num}</span>
            ${f.isRepeat ? `<span class="xp-repeat">חוזר ×${f.repeatCount}</span>` : ''}
            <span class="xp-stamp ${st ?? 'none'}">${st ? STATUS_LABEL[st] : 'ללא מענה'}</span>
          </div>
          <table class="xp-kv">
            <tr><th>סוג המשימה</th><td>${esc(f.taskType)}</td><th>אחראי</th><td>${esc(f.owner)}</td></tr>
            <tr><th>תיאור הליקוי</th><td colspan="3">${esc(f.description)}</td></tr>
            <tr><th>תאריך סיום נדרש</th><td>${esc(f.dueDate)}</td><th>תאריך מענה</th><td>${esc(fmtIso(resp?.answeredAt))}</td></tr>
            <tr><th>הערה</th><td colspan="3">${esc(resp?.note ?? '') || '—'}</td></tr>
          </table>
          ${photos.length ? `<div class="xp-photos">${photos.map((u) => `<img src="${u}">`).join('')}</div>` : ''}
        </div>
      </div>`);
    blocks.push(detail);
    first = false;
  }
  return { blocks, tableHead };
}

function newPage(r: Report, root: HTMLElement) {
  const page = el(`<div class="xp-page" dir="rtl" lang="he" style="width:${PAGE_W}px;height:${PAGE_H}px;padding:${PAD}px">
    ${pageHeader(r)}<div class="xp-body"></div><div class="xp-footer"></div></div>`);
  root.appendChild(page);
  return page;
}

/**
 * Turn an element into a picture. html2canvas copies the whole document every time,
 * so everything else on the page is left out: with a long report that is most of the work.
 */
export const paint = (node: HTMLElement, scale: number, backgroundColor: string | null) =>
  html2canvas(node, { scale, backgroundColor, logging: false, ignoreElements: (e) => !document.head.contains(e) && !e.contains(node) && !node.contains(e) });

export async function waitImages(root: HTMLElement) {
  await Promise.all(
    Array.from(root.querySelectorAll('img')).map((img) =>
      img.complete ? Promise.resolve() : new Promise((res) => ((img.onload = res), (img.onerror = res))),
    ),
  );
  await document.fonts.ready;
}

/** Pack blocks into A4 pages, repeating the table header for table rows. */
function paginate(r: Report, root: HTMLElement, blocks: HTMLElement[], tableHead: string, pageNumbers: boolean): HTMLElement[] {
  const pages: HTMLElement[] = [];
  let page = newPage(r, root);
  pages.push(page);
  let body = page.querySelector('.xp-body') as HTMLElement;
  const limit = () => body.clientHeight;
  let tableHeadShown = false;

  for (const b of blocks) {
    const isRow = b.dataset.table === '1';
    if (b.dataset.newpage && body.childElementCount) {
      page = newPage(r, root);
      pages.push(page);
      body = page.querySelector('.xp-body') as HTMLElement;
    }
    if (isRow && !tableHeadShown) {
      body.appendChild(el(`<div class="xp-block xp-thead">${tableHead}</div>`));
      tableHeadShown = true;
    }
    body.appendChild(b);
    if (body.scrollHeight > limit() && body.childElementCount > 1) {
      body.removeChild(b);
      if (body.lastElementChild?.classList.contains('xp-thead')) body.removeChild(body.lastElementChild);
      page = newPage(r, root);
      pages.push(page);
      body = page.querySelector('.xp-body') as HTMLElement;
      if (isRow) body.appendChild(el(`<div class="xp-block xp-thead">${tableHead}</div>`));
      body.appendChild(b);
    }
    if (!isRow) tableHeadShown = false;
  }
  if (pageNumbers) pages.forEach((p, i) => {
    (p.querySelector('.xp-footer') as HTMLElement).textContent = `עמוד ${i + 1} מתוך ${pages.length}`;
  });
  return pages;
}

/** The response as a document of its own, for reports without a usable original PDF. */
export async function exportStandalone(r: Report): Promise<Blob> {
  const { pdf } = await renderPages(r, { details: r.findings, detailsTitle: 'פירוט מענה לפי ממצא', pageNumbers: true });
  return pdf.output('blob');
}

/** Summary pages, followed by detail cards for the given findings. */
export async function renderPages(r: Report, opts: ExportOptions): Promise<{ pdf: jsPDF; summaryPages: number }> {
  const root = el(`<div class="xp-root"></div>`);
  document.body.appendChild(root);
  try {
    const { blocks, tableHead } = await buildBlocks(r, opts);
    // Mount blocks once so images decode before measuring.
    const staging = el(`<div class="xp-page" style="width:${PAGE_W}px;padding:${PAD}px"></div>`);
    blocks.forEach((b) => staging.appendChild(b));
    root.appendChild(staging);
    await waitImages(staging);
    root.removeChild(staging);

    const pages = paginate(r, root, blocks, tableHead, opts.pageNumbers);
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    for (let i = 0; i < pages.length; i++) {
      const canvas = await paint(pages[i], 2, '#ffffff');
      if (i > 0) pdf.addPage();
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.85), 'JPEG', 0, 0, 210, 297);
    }
    pdf.setProperties({ title: `מענה לדוח ${r.header.reportNumber}` });
    const firstDetail = pages.findIndex((p) => p.querySelector('.xp-detail'));
    return { pdf, summaryPages: firstDetail < 0 ? pages.length : firstDetail };
  } finally {
    root.remove();
  }
}
