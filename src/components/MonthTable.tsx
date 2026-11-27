import type { ActivityDay, DailyMinimum } from '../types/activity';
import { fmt, fmtPct, MONTHS } from '../lib/format';
import { daysWithMetric, type MetricInfo } from '../lib/metric';
import { average, groupBy, median, reachedMinimum } from '../lib/stats';

interface MonthTableProps {
  days: ActivityDay[];
  minimum: DailyMinimum;
  metric: MetricInfo;
}

interface Cell {
  mean: number;
  median: number;
  reached: number;
  days: number;
}

function summarize(group: ActivityDay[] | undefined, minimum: DailyMinimum, metric: MetricInfo): Cell | null {
  if (!group?.length) return null;
  const values = group.map((d) => metric.value(d));
  return { mean: average(values), median: median(values), reached: group.filter((d) => reachedMinimum(d, minimum)).length / group.length, days: group.length };
}

function CellView({ cell, label, strong }: { cell: Cell | null; label: string; strong?: boolean }) {
  if (!cell) return <td className="mt-cell empty">—</td>;
  // The tint follows the share of days at the daily minimum, the same signal as the calendar's green.
  const tint = `color-mix(in srgb, var(--accent) ${Math.round(8 + cell.reached * 40)}%, transparent)`;
  return (
    <td className={`mt-cell ${strong ? 'total' : ''}`} style={{ background: tint }} title={`${label}: average ${fmt(cell.mean)}, median ${fmt(cell.median)} · minimum reached on ${fmtPct(cell.reached)} of ${cell.days} days`}>
      <div className="mt-mean">{fmt(cell.mean)}</div>
      <div className="mt-median">{fmt(cell.median)}</div>
    </td>
  );
}

export function MonthTable({ days: rawDays, minimum, metric }: MonthTableProps) {
  const days = daysWithMetric(rawDays, metric.key);
  const years = [...new Set(days.map((d) => d.date.slice(0, 4)))].sort();
  const byMonth = groupBy(days, (d) => d.date.slice(0, 7));
  const byYear = groupBy(days, (d) => d.date.slice(0, 4));
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Month by month</h2>
        <span className="muted small">{metric.unit} per day · <b className="ink">average</b> over median · darker = more days at the minimum</span>
      </div>
      <div className="scroll">
        <table className="month-table">
          <thead><tr><th />{years.map((y) => <th key={y} className="num">{y}</th>)}</tr></thead>
          <tbody>
            {MONTHS.map((name, m) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                {years.map((y) => { const key = `${y}-${String(m + 1).padStart(2, '0')}`; return <CellView key={key} cell={summarize(byMonth.get(key), minimum, metric)} label={`${name} ${y}`} />; })}
              </tr>
            ))}
            <tr className="mt-year">
              <th scope="row">Year</th>
              {years.map((y) => <CellView key={y} cell={summarize(byYear.get(y), minimum, metric)} label={y} strong />)}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
