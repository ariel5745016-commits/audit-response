import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { STATUS_LABEL, emptyResponse, exportName, summarize, type Finding, type FindingResponse, type Report } from '../model';
import { getSource, saveReport } from '../store';
import { ProgressBar } from './ProgressBar';
import { FindingSheet } from './FindingSheet';
import { useBlobUrl } from './useBlobUrl';
import { canShareFile, sharePdf, downloadPdf } from '../export/deliver';

type Filter = 'all' | 'none' | 'done' | 'partial' | 'notdone' | 'repeat';
const FILTERS: [Filter, string][] = [
  ['all', 'הכל'],
  ['none', 'ממתין לתגובה'],
  ['done', 'טופל'],
  ['partial', 'חלקית'],
  ['notdone', 'לא טופל'],
  ['repeat', 'חוזרים'],
];

interface Props { report: Report; onChange: (r: Report) => void }

export function ReportScreen({ report, onChange }: Props) {
  const [filter, setFilter] = useState<Filter>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState('');
  const [pdf, setPdf] = useState<{ blob: Blob; name: string; standalone: boolean } | null>(null);
  const saveTimer = useRef<number>(undefined);
  const pending = useRef<Report | null>(null);

  const flushSave = () => {
    clearTimeout(saveTimer.current);
    if (pending.current) saveReport(pending.current).catch(() => {}); // App shows the failure
    pending.current = null;
  };

  // Never lose a debounced note edit when leaving the screen or backgrounding the app.
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && flushSave();
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      flushSave();
    };
  }, []);

  // Photos take a while to process, and meanwhile other answers may change: always build on the latest version.
  const latest = useRef(report);
  useLayoutEffect(() => {
    latest.current = report;
  }, [report]);
  const setResponse = (id: string, change: (r: FindingResponse) => FindingResponse, immediate = false) => {
    const { responses } = latest.current;
    const next = { ...latest.current, responses: { ...responses, [id]: change(responses[id] ?? emptyResponse()) } };
    latest.current = next;
    onChange(next);
    pending.current = next;
    clearTimeout(saveTimer.current);
    if (immediate) flushSave();
    else saveTimer.current = window.setTimeout(flushSave, 400);
  };

  // An open window is a step in the browser history, so the phone's back gesture closes it and stays in the report.
  const closing = useRef(false);
  const mounted = useRef(true);
  const pushWindow = () => history.pushState({ window: true }, '');
  const closeWindow = () => {
    if (closing.current) return; // a double tap must not go back twice
    closing.current = true;
    history.back();
  };
  useEffect(() => {
    const onBack = () => {
      closing.current = false;
      if (pdf) setPdf(null);
      else setOpenId(null);
    };
    addEventListener('popstate', onBack);
    return () => removeEventListener('popstate', onBack);
  }, [pdf]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const editFindings = () => {
    flushSave();
    const next = { ...latest.current, confirmed: false };
    onChange(next);
    saveReport(next).catch(() => {}); // App shows the failure
  };

  const shown = useMemo(
    () =>
      report.findings.filter((f) => {
        const st = report.responses[f.id]?.status;
        if (filter === 'all') return true;
        if (filter === 'none') return !st;
        if (filter === 'repeat') return f.isRepeat;
        return st === filter;
      }),
    [report, filter],
  );

  const s = summarize(report);
  const open = report.findings.find((f) => f.id === openId);

  async function onExport() {
    setExporting(true);
    try {
      const source = await getSource(report.id);
      let blob: Blob | undefined;
      if (source) {
        try {
          const { exportOnOriginal } = await import('../export/onOriginal');
          blob = await exportOnOriginal(report, source, (done, total) => setProgress(` ${done}/${total}`));
        } catch (e) {
          // Some PDFs cannot be edited (damaged or restricted); the answer must still go out.
          console.error(e);
        }
      }
      const standalone = !blob;
      blob ??= await (await import('../export/exportPdf')).exportStandalone(report);
      if (!mounted.current) return;
      pushWindow();
      setPdf({ blob, name: exportName(report), standalone });
    } catch (e) {
      console.error(e);
      alert('הפקת הדוח נכשלה. נסה שוב.');
    } finally {
      setExporting(false);
      setProgress('');
    }
  }

  return (
    <div className="screen">
      <header className="topbar sticky">
        <div className="topbar-row">
          <a href="#" className="back" aria-label="חזרה לרשימה">→</a>
          <div className="topbar-title">
            <h1>{report.header.projectName}</h1>
            <div className="sub">
              {report.header.auditType} · דיווח {report.header.reportNumber} · {report.header.auditDate}
            </div>
          </div>
          <button className="edit-findings" disabled={exporting} onClick={editFindings}>עריכת ממצאים</button>
        </div>
        <ProgressBar report={report} showLegend />
        <nav className="filters">
          {FILTERS.map(([k, label]) => (
            <button key={k} className={'chip' + (filter === k ? ' active' : '')} onClick={() => setFilter(k)}>
              {label}
              {k === 'none' && s.none ? ` (${s.none})` : ''}
            </button>
          ))}
        </nav>
      </header>

      <main className="content cards">
        {shown.length === 0 && <p className="empty">אין ממצאים בסינון הזה.</p>}
        {shown.map((f) => (
          <FindingCard key={f.id} f={f} resp={report.responses[f.id]} onOpen={() => {
            pushWindow();
            setOpenId(f.id);
          }} />
        ))}
      </main>

      <footer className="bottombar">
        <button className="btn-primary big" disabled={exporting} onClick={onExport}>
          {exporting ? `מפיק דוח…${progress}` : '📄 הפק דוח מענה'}
        </button>
      </footer>

      {open && (
        <FindingSheet
          key={open.id}
          finding={open}
          resp={report.responses[open.id] ?? emptyResponse()}
          onChange={(change, immediate) => setResponse(open.id, change, immediate)}
          onClose={closeWindow}
        />
      )}

      {pdf && (
        <div className="sheet-backdrop" onClick={closeWindow}>
          <div className="sheet small" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />
            <h2 className="sheet-title">דוח המענה מוכן</h2>
            <p className="hint">{pdf.name}</p>
            {pdf.standalone && (
              <p className="notice">אי אפשר היה לכתוב על גבי הדוח המקורי, ולכן המענה הופק כמסמך נפרד. העלאה מחדש של הדוח עשויה לפתור זאת.</p>
            )}
            {s.none > 0 && <p className="notice">{s.none === 1 ? 'לממצא אחד' : `ל-${s.none} ממצאים`} עדיין לא נבחר סטטוס. בטבלה שבתחילת הדוח הם מופיעים כ״ללא מענה״.</p>}
            {canShareFile(pdf.blob, pdf.name) && (
              <button className="btn-primary big" onClick={() => sharePdf(pdf.blob, pdf.name).catch(() => {})}>
                📤 שתף (וואטסאפ / מייל)
              </button>
            )}
            <button className="btn-secondary big" onClick={() => downloadPdf(pdf.blob, pdf.name)}>⬇ הורד PDF</button>
            <button className="btn-text" onClick={closeWindow}>סגור</button>
          </div>
        </div>
      )}
    </div>
  );
}

function FindingCard({ f, resp, onOpen }: { f: Finding; resp?: FindingResponse; onOpen: () => void }) {
  const thumb = useBlobUrl(resp?.photos[0]?.blob);
  const st = resp?.status;
  return (
    <button className={`finding-card ${st ?? 'none'}`} onClick={onOpen}>
      <div className="fc-main">
        <div className="fc-top">
          <span className="num-badge">{f.num}</span>
          {f.isRepeat && <span className="repeat-tag">חוזר ×{f.repeatCount}</span>}
          <span className={`status-tag ${st ?? 'none'}`}>{st ? STATUS_LABEL[st] : 'ממתין'}</span>
        </div>
        <p className="fc-desc">{f.description}</p>
        <div className="fc-due">יעד: {f.dueDate || '—'}{resp?.note ? ' · 📝' : ''}</div>
      </div>
      {thumb && (
        <div className="fc-thumb">
          <img src={thumb} alt="" />
          {resp!.photos.length > 1 && <span className="thumb-count">{resp!.photos.length}</span>}
        </div>
      )}
    </button>
  );
}
