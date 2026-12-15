import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Report } from './model';
import { getReport, requestPersistence, saveState } from './store';
import { ReportList } from './ui/ReportList';
import { ConfirmScreen } from './ui/ConfirmScreen';
import { ReportScreen } from './ui/ReportScreen';

type Route = { name: 'list' } | { name: 'report'; id: string };

function readRoute(): Route {
  const m = location.hash.match(/^#\/r\/(.+)$/);
  return m ? { name: 'report', id: m[1] } : { name: 'list' };
}

export default function App() {
  const [route, setRoute] = useState<Route>(readRoute);
  const [report, setReport] = useState<Report | null>(null);

  // A PDF dragged onto any screen opens as a new report; without this the browser would leave the app to show it.
  const [dragging, setDragging] = useState(false);
  const [dropped, setDropped] = useState<File[] | null>(null);
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      setDragging(true);
    };
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = 'copy';
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const files = Array.from(e.dataTransfer!.files);
      if (!files.length) return;
      location.hash = '';
      setDropped(files);
    };
    addEventListener('dragenter', enter);
    addEventListener('dragover', over);
    addEventListener('dragleave', leave);
    addEventListener('drop', drop);
    return () => {
      removeEventListener('dragenter', enter);
      removeEventListener('dragover', over);
      removeEventListener('dragleave', leave);
      removeEventListener('drop', drop);
    };
  }, []);

  const saveFailed = useSyncExternalStore(saveState.subscribe, saveState.failed);

  useEffect(() => {
    requestPersistence();
    const onHash = () => setRoute(readRoute());
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (route.name !== 'report') return setReport(null);
    let alive = true;
    getReport(route.id).then((r) => {
      if (!alive) return;
      if (r) setReport(r);
      else location.hash = '';
    });
    return () => {
      alive = false;
    };
  }, [route]);

  // The same report may have been answered in another tab: show that version instead of writing over it.
  useEffect(() => {
    if (route.name !== 'report') return;
    const onShow = async () => {
      if (document.visibilityState !== 'visible') return;
      const stored = await getReport(route.id);
      // `report` is what was on screen when the tab came back; anything typed since then wins.
      if (stored) setReport((cur) => (cur === report && JSON.stringify(cur) !== JSON.stringify(stored) ? stored : cur));
    };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [route, report]);

  // A photo or an AI answer that arrives after the user moved on must not bring the old report back.
  const onChange = (r: Report) => setReport((cur) => (cur?.id === r.id ? r : cur));
  const screen = () => {
    if (route.name === 'list') return <ReportList dropped={dropped} onDroppedTaken={() => setDropped(null)} />;
    if (report?.id !== route.id) return <div className="loading">טוען…</div>;
    const Screen = report.confirmed ? ReportScreen : ConfirmScreen;
    return <Screen key={report.id} report={report} onChange={onChange} />;
  };
  return (
    <>
      {saveFailed && (
        <p className="save-failed" role="alert">
          השינויים האחרונים לא נשמרו, כנראה כי אין מקום פנוי במכשיר. אל תסגור את הדף. מחק ברשימה דוח שכבר לא צריך, והשמירה תתבצע שוב.
        </p>
      )}
      {screen()}
      {dragging && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-box">שחרר כאן כדי לפתוח את הדוח</div>
        </div>
      )}
    </>
  );
}
