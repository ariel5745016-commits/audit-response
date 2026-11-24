import { useEffect, useRef, useState } from 'react';
import { summarize, uid, type Report } from '../model';
import { deleteReport, listReports, saveReport } from '../store';
import { ProgressBar } from './ProgressBar';

export function ReportList() {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [busy, setBusy] = useState(false);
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
      const parsed = await parsePdfFile(file);
      const r: Report = {
        id: uid(),
        createdAt: new Date().toISOString(),
        fileName: file.name,
        confirmed: false,
        header: parsed.header,
        findings: parsed.findings.map((f) => ({ ...f, id: uid() })),
        responses: {},
      };
      await saveReport(r);
      if (!parsed.findings.length)
        setError('לא זוהו ממצאים בקובץ. אפשר להוסיף אותם ידנית במסך הבא.');
      location.hash = `#/r/${r.id}`;
    } catch (e) {
      console.error(e);
      setError('לא הצלחתי לקרוא את הקובץ. ודא שזה PDF של דוח מבדק.');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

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
          {busy ? 'קורא את הדוח…' : '＋ העלה דוח PDF'}
        </button>
        <input ref={input} type="file" accept="application/pdf" hidden onChange={(e) => onFile(e.target.files?.[0])} />
        {error && <p className="error">{error}</p>}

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
