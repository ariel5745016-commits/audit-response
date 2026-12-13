import { AiPanel } from './AiPanel';
import { Originals } from './Originals';
import { uid, type Finding, type Report, type ReportHeader } from '../model';
import { saveReport } from '../store';

interface Props { report: Report; onChange: (r: Report) => void }

export function ConfirmScreen({ report, onChange }: Props) {
  const update = (r: Report) => {
    onChange(r);
    saveReport(r);
  };
  const setHeader = (k: keyof ReportHeader, v: string) => update({ ...report, header: { ...report.header, [k]: v } });
  const setFinding = (id: string, patch: Partial<Finding>) =>
    update({ ...report, findings: report.findings.map((f) => (f.id === id ? { ...f, ...patch } : f)) });
  const remove = (id: string) => update({ ...report, findings: report.findings.filter((f) => f.id !== id) });
  const add = () => {
    const num = Math.max(0, ...report.findings.map((f) => f.num)) + 1;
    update({
      ...report,
      findings: [
        ...report.findings,
        { id: uid(), num, taskType: 'משימה מתקנת', owner: '', description: '', dueDate: '', isRepeat: false, repeatCount: 0 },
      ],
    });
  };

  const h = report.header;
  return (
    <div className="screen">
      <header className="topbar">
        <a href="#" className="back" aria-label="חזרה">→</a>
        <h1>בדיקת הממצאים שחולצו</h1>
      </header>
      <main className="content confirm">
        {report.findings.length ? (
          <>
            <p className="hint">זוהו {report.findings.length} ממצאים. בדוק ותקן אם צריך, ואז אשר.</p>
            <details className="card">
              <summary>הזיהוי לא נכון? קרא את הדוח עם AI</summary>
              <AiPanel report={report} onResult={update} />
            </details>
          </>
        ) : (
          <section className="card">
            <h2 className="ai-title">הדוח בתבנית לא מוכרת</h2>
            <AiPanel report={report} onResult={update} />
          </section>
        )}
        <section className="card form">
          <label>סוג מבדק<input value={h.auditType} onChange={(e) => setHeader('auditType', e.target.value)} /></label>
          <label>שם הפרויקט<input value={h.projectName} onChange={(e) => setHeader('projectName', e.target.value)} /></label>
          <div className="row2">
            <label>מס' פרויקט<input dir="ltr" value={h.projectNumber} onChange={(e) => setHeader('projectNumber', e.target.value)} /></label>
            <label>מס' דיווח<input inputMode="numeric" value={h.reportNumber} onChange={(e) => setHeader('reportNumber', e.target.value)} /></label>
            <label>תאריך מבדק<input value={h.auditDate} onChange={(e) => setHeader('auditDate', e.target.value)} /></label>
          </div>
        </section>

        {report.findings.map((f) => (
          <section key={f.id} className="card form finding-edit">
            <div className="finding-edit-head">
              <span className="num-badge">{f.num}</span>
              <button className="link-danger" onClick={() => remove(f.id)}>הסר</button>
            </div>
            <textarea rows={3} value={f.description} onChange={(e) => setFinding(f.id, { description: e.target.value })} />
            <Originals photos={f.originals ?? []} />
            <div className="row2">
              <label>תאריך יעד<input value={f.dueDate} onChange={(e) => setFinding(f.id, { dueDate: e.target.value })} /></label>
              <label>מס' חזרות
                <input inputMode="numeric" value={f.repeatCount}
                  onChange={(e) => {
                    const n = Number(e.target.value.replace(/\D/g, '')) || 0;
                    setFinding(f.id, { repeatCount: n, isRepeat: n > 0 });
                  }} />
              </label>
            </div>
          </section>
        ))}
        <button className="btn-secondary" onClick={add}>＋ הוסף ממצא</button>
      </main>
      <footer className="bottombar">
        <button className="btn-primary big" disabled={!report.findings.length} onClick={() => update({ ...report, confirmed: true })}>
          ✓ אישור והתחלת מענה
        </button>
      </footer>
    </div>
  );
}
