import { useEffect, useRef, useState } from 'react';
import { summarize, uid, type Report } from '../model';
import { deleteReport, listReports, saveReport, saveSource } from '../store';
import { ProgressBar } from './ProgressBar';

/** Safari clears a site's data after a week without visits, but not that of an app on the home screen. */
const inIosBrowser =
  (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) &&
  !matchMedia('(display-mode: standalone)').matches;

interface Props {
  /** Files dragged onto the window. */
  dropped?: File[] | null;
  onDroppedTaken?: () => void;
}

export function ReportList({ dropped, onDroppedTaken }: Props = {}) {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);

  const refresh = () => listReports().then(setReports);
  useEffect(() => {
    refresh();
  }, []);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const { parsePdfFile } = await import('../pdf/loadPdf');
      const parsed = await parsePdfFile(file, setProgress);
      const r: Report = {
        id: uid(),
        createdAt: new Date().toISOString(),
        fileName: file.name,
        confirmed: false,
        header: parsed.header,
        findings: parsed.findings.map((f) => ({ ...f, id: uid() })),
        warnings: parsed.warnings,
        scanned: parsed.scanned,
        responses: {},
      };
      await saveSource(r.id, file);
      await saveReport(r).catch(async (e) => {
        await deleteReport(r.id); // nothing was answered yet, so leave no half of it behind
        throw e;
      });
      location.hash = `#/r/${r.id}`;
    } catch (e) {
      console.error(e);
      setError(
        e instanceof DOMException && e.name === 'QuotaExceededError'
          ? 'אין מספיק מקום פנוי במכשיר לשמירת הדוח. מחק דוח ישן או פנה מקום, ונסה שוב.'
          : 'לא הצלחתי לקרוא את הקובץ. ודא שזה קובץ PDF תקין ולא נעול בסיסמה.',
      );
    } finally {
      setBusy(false);
      setProgress(0);
      if (input.current) input.current.value = '';
    }
  }

  const taken = useRef<File[] | null>(null);
  useEffect(() => {
    if (!dropped || taken.current === dropped) return; // the same drop is opened once
    taken.current = dropped;
    onDroppedTaken?.();
    if (busy) return;
    const pdf = dropped.find((f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
    if (!pdf) setError('אפשר לגרור לכאן רק קובץ PDF של דוח.');
    else void onFile(pdf);
  }, [dropped]); // eslint-disable-line react-hooks/exhaustive-deps

  async function onDelete(r: Report) {
    if (!confirm(`למחוק את דוח ${r.header.reportNumber || r.fileName}? כל המענים והתמונות יימחקו.`)) return;
    await deleteReport(r.id);
    refresh();
  }

  return (
    <div className="screen">
      <header className="topbar">
        <h1>מענה לדוחות מבדק</h1>
      </header>
      <main className="content">
        <button className="btn-primary big" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? `קורא את הדוח… ${Math.round(progress * 100)}%` : '＋ העלה דוח PDF'}
        </button>
        <input ref={input} type="file" accept="application/pdf" hidden onChange={(e) => onFile(e.target.files?.[0])} />
        <p className="hint drag-hint">אפשר גם לגרור קובץ PDF לכאן</p>
        {error && <p className="error">{error}</p>}
        {inIosBrowser && (
          <p className="notice">
            באייפון ובאייפד: לפני העלאת הדוח הראשון, הוסף את האתר למסך הבית (כפתור השיתוף, ואז ״הוסף למסך הבית״) ועבוד משם. בדפדפן עצמו, Safari עלול למחוק את הדוחות אחרי שבוע בלי כניסה לאתר.
          </p>
        )}

        {reports && reports.length === 0 && <p className="empty">עדיין אין דוחות. העלה את הדוח הראשון.</p>}
        <ul className="report-list">
          {reports?.map((r) => {
            const s = summarize(r);
            return (
              <li key={r.id} className="report-item">
                <a href={`#/r/${r.id}`} className="report-link">
                  <div className="report-type">{r.header.auditType || 'דוח מבדק'}</div>
                  <div className="report-name">{r.header.projectName || r.fileName}</div>
                  <div className="report-meta">
                    דיווח {r.header.reportNumber || '—'} · {r.header.auditDate || '—'} · נענו {s.total - s.none}/{s.total}
                  </div>
                  <ProgressBar report={r} />
                </a>
                <button className="icon-btn" aria-label="מחק דוח" onClick={() => onDelete(r)}>
                  🗑
                </button>
              </li>
            );
          })}
        </ul>
      </main>
    </div>
  );
}
