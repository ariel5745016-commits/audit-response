import { useEffect, useState } from 'react';
import type { Report } from './model';
import { getReport, requestPersistence } from './store';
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

  if (route.name === 'list') return <ReportList />;
  if (!report) return <div className="loading">טוען…</div>;
  if (!report.confirmed) return <ConfirmScreen report={report} onChange={setReport} />;
  return <ReportScreen report={report} onChange={setReport} />;
}
