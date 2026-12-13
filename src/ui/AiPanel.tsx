import { useEffect, useRef, useState } from 'react';
import { uid, type Report } from '../model';
import { getSource } from '../store';
import { getKey, setKey } from '../ai/key';

interface Props { report: Report; onResult: (r: Report) => void }

export function AiPanel({ report, onResult }: Props) {
  const [key, setKeyState] = useState(getKey);
  const [editKey, setEditKey] = useState(!key);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // The panel closes when the list is approved; a late answer must not replace a report already being answered.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  async function run() {
    if (report.findings.length && !confirm('הקריאה עם AI תחליף את רשימת הממצאים הנוכחית. להמשיך?')) return;
    setBusy(true);
    setError('');
    try {
      const source = await getSource(report.id);
      if (!source) throw new Error('no source');
      const [{ readLayout, attachOriginals }, { readWithAi }] = await Promise.all([
        import('../pdf/loadPdf'),
        import('../ai/readWithAi'),
      ]);
      const pages = await readLayout(source);
      const res = await readWithAi(pages, key.trim());
      if (!res.findings.length) {
        setError('ה-AI לא מצא ליקויים בדוח. אפשר להוסיף ממצאים ידנית.');
        return;
      }
      const findings = await attachOriginals(source, pages, res.findings);
      setKey(key);
      if (!open.current) return;
      const h = res.header;
      onResult({
        ...report,
        header: {
          auditType: h.auditType || report.header.auditType,
          projectNumber: h.projectNumber || report.header.projectNumber,
          projectName: h.projectName || report.header.projectName,
          reportNumber: h.reportNumber || report.header.reportNumber,
          auditDate: h.auditDate || report.header.auditDate,
        },
        findings: findings.map((f) => ({ ...f, id: uid() })),
        warnings: [],
      });
    } catch (e) {
      console.error(e);
      const { AiError } = await import('../ai/readWithAi');
      setError(e instanceof AiError ? e.message : 'קריאת הדוח עם AI נכשלה. נסה שוב.');
      if (e instanceof AiError && e.message.includes('מפתח')) setEditKey(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ai-panel form">
      <p>ה-AI של Google יקרא את הטקסט של הדוח ויזהה את הממצאים. התמונות לא נשלחות.</p>
      <p className="ai-warn">
        הטקסט, כולל שמות שמופיעים בדוח, נשלח ל-Google. במסלול החינמי Google רשאית להשתמש בו לשיפור המוצרים שלה. מספרי טלפון
        וכתובות מייל מוסתרים לפני השליחה.
      </p>
      {editKey ? (
        <label>
          מפתח Gemini (נשמר רק במכשיר הזה)
          <input dir="ltr" type="password" autoComplete="off" value={key} onChange={(e) => setKeyState(e.target.value)} />
          <a className="ai-link" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
            קבלת מפתח חינמי ב-Google AI Studio
          </a>
        </label>
      ) : (
        <button className="btn-text" onClick={() => setEditKey(true)}>החלף מפתח</button>
      )}
      {error && <p className="error">{error}</p>}
      <button className="btn-primary" disabled={busy || !key.trim()} onClick={run}>
        {busy ? 'קורא את הדוח…' : 'שלח את הטקסט וזהה ממצאים'}
      </button>
    </div>
  );
}
