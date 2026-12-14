import { AiPanel } from './AiPanel';
import { Originals } from './Originals';
import { isAnswered, uid, type Finding, type Report, type ReportHeader } from '../model';
import { saveReport } from '../store';

interface Props { report: Report; onChange: (r: Report) => void }

export function ConfirmScreen({ report, onChange }: Props) {
  const update = (r: Report) => {
    onChange(r);
    saveReport(r).catch(() => {}); // App shows the failure
  };
  const setHeader = (k: keyof ReportHeader, v: string) => update({ ...report, header: { ...report.header, [k]: v } });
  const setFinding = (id: string, patch: Partial<Finding>) =>
    update({ ...report, findings: report.findings.map((f) => (f.id === id ? { ...f, ...patch } : f)) });
  const answered = report.findings.some((f) => isAnswered(report.responses[f.id]));
  const remove = (f: Finding) => {
    const answer = isAnswered(report.responses[f.id]) ? ' המענה שנכתב לו לא ייכלל בדוח.' : '';
    if (!confirm(`להסיר את ממצא ${f.num} מהרשימה?${answer}`)) return;
    update({ ...report, findings: report.findings.filter((x) => x.id !== f.id) });
  };
  const nums = new Set(report.findings.map((f) => f.num));
  const maxNum = Math.max(0, ...nums);
  // The known template numbers its findings 1, 2, 3..., so a gap means one was not read.
  const missing = report.findings.some((f) => f.taskType)
    ? Array.from({ length: maxNum }, (_, i) => i + 1).filter((n) => !nums.has(n))
    : [];
  const add = () => {
    const num = missing[0] ?? maxNum + 1;
    update({
      ...report,
      findings: [
        ...report.findings,
        { id: uid(), num, taskType: 'משימה מתקנת', owner: '', description: '', dueDate: '', isRepeat: false, repeatCount: 0 },
      ].sort((a, b) => a.num - b.num),
    });
  };

  const h = report.header;
  const warnings = report.warnings ?? [];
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
            {missing.length > 0 && (
              <p className="error" role="alert">
                ברשימה חסר ממצא מספר {missing.join(', ')}. אם הוא מופיע בדוח, הוסף אותו בתחתית המסך.
              </p>
            )}
            {warnings.map((w) => <p key={w} className="error" role="alert">{w}</p>)}
            {warnings.length > 0 && <p className="hint">בדוק מול הדוח. אפשר להוסיף ממצא ידנית בתחתית המסך{answered ? '' : ', או לקרוא את הדוח עם AI'}.</p>}
            {/* Reading again replaces the list, and with it the answers already given. */}
            {!answered && (
              <details className="card">
                <summary>הזיהוי לא נכון? קרא את הדוח עם AI</summary>
                <AiPanel report={report} onResult={update} />
              </details>
            )}
          </>
        ) : report.scanned ? (
          <section className="card">
            <h2 className="ai-title">הדוח סרוק, ואין בו טקסט</h2>
            <p className="hint">
              הקובץ מכיל תמונות של העמודים, ולכן אי אפשר לזהות בו ממצאים. בקש מעורך הדוח את קובץ ה-PDF המקורי. אפשר גם להוסיף את הממצאים ידנית בתחתית המסך.
            </p>
          </section>
        ) : (
          <section className="card">
            <h2 className="ai-title">{h.auditType ? 'לא נמצאו בדוח ממצאים לטיפול' : 'הדוח בתבנית לא מוכרת'}</h2>
            {warnings.map((w) => <p key={w} className="error" role="alert">{w}</p>)}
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
              <button className="link-danger" onClick={() => remove(f)}>הסר</button>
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
          {answered ? '✓ אישור וחזרה למענה' : '✓ אישור והתחלת מענה'}
        </button>
      </footer>
    </div>
  );
}
