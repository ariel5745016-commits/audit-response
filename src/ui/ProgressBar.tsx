import { summarize, type Report } from '../model';

export function ProgressBar({ report, showLegend }: { report: Report; showLegend?: boolean }) {
  const s = summarize(report);
  const pct = (n: number) => (s.total ? (n / s.total) * 100 : 0);
  return (
    <div className="progress">
      <div className="progress-bar" role="img" aria-label={`טופלו ${s.done} מתוך ${s.total}`}>
        <span className="seg done" style={{ width: pct(s.done) + '%' }} />
        <span className="seg partial" style={{ width: pct(s.partial) + '%' }} />
        <span className="seg notdone" style={{ width: pct(s.notdone) + '%' }} />
      </div>
      {showLegend && (
        <div className="progress-legend">
          <span><i className="dot done" />טופל {s.done}</span>
          <span><i className="dot partial" />חלקית {s.partial}</span>
          <span><i className="dot notdone" />לא טופל {s.notdone}</span>
          <span><i className="dot none" />ללא מענה {s.none}</span>
        </div>
      )}
    </div>
  );
}
