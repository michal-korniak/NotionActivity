import type { ActivityDay, DailyMinimum } from '../types/activity';
import { fmt, fmtDate, fmtK } from '../lib/format';
import { daysWithMetric, METRICS, type MetricInfo } from '../lib/metric';
import { distribution, type Distribution } from '../lib/stats';

interface PercentilesProps {
  days: ActivityDay[];
  previous: ActivityDay[];
  minimum: DailyMinimum;
  metric: MetricInfo;
}

const ROWS: { key: keyof Distribution; label: string; hint: string }[] = [
  { key: 'min', label: 'Minimum', hint: 'lowest day' },
  { key: 'p5', label: 'P5', hint: '5% of days were below' },
  { key: 'p10', label: 'P10', hint: '10% of days were below' },
  { key: 'p25', label: 'P25 (Q1)', hint: 'a quarter of days were below' },
  { key: 'median', label: 'Median', hint: 'half of days were below' },
  { key: 'p75', label: 'P75 (Q3)', hint: 'a quarter of days were above' },
  { key: 'p90', label: 'P90', hint: '10% of days were above' },
  { key: 'p95', label: 'P95', hint: '5% of days were above' },
  { key: 'max', label: 'Maximum', hint: 'highest day' },
  { key: 'mean', label: 'Average', hint: 'pulled up by a few big days when above the median' },
];

const value = (d: Distribution, key: keyof Distribution) => d[key];

function extremeDay(days: ActivityDay[], metric: MetricInfo, highest: boolean): ActivityDay | null {
  return daysWithMetric(days, metric.key).reduce<ActivityDay | null>((pick, d) => !pick || (highest ? metric.value(d) > metric.value(pick) : metric.value(d) < metric.value(pick)) ? d : pick, null);
}

function ExtremeDate({ day }: { day: ActivityDay | null }) {
  if (!day) return null;
  return <><a href={day.url} target="_blank" rel="noreferrer" className="date-link">{fmtDate(day.date)}</a>{day.note ? ` · ${day.note}` : ''}</>;
}

function distributionOf(days: ActivityDay[], metric: MetricInfo): Distribution | null {
  const values = daysWithMetric(days, metric.key).map((d) => metric.value(d));
  return values.length ? distribution(values) : null;
}

function niceStep(range: number, count: number): number {
  const rough = range / count;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  return ([1, 2, 2.5, 5, 10].find((m) => m * magnitude >= rough) ?? 10) * magnitude;
}

// Labels sit in a legend below the plot rather than on it: quartiles of a tight distribution are too close together for labels at their positions.
function BoxPlot({ d, threshold, metric }: { d: Distribution; threshold: number; metric: MetricInfo }) {
  const low = Math.min(d.p5, threshold > 0 ? threshold : d.p5);
  const high = Math.max(d.p95, threshold);
  const step = niceStep((high - low) * 1.2 || 1, 6);
  const scaleMin = Math.max(0, Math.floor((low - (high - low) * 0.08) / step) * step);
  const scaleMax = Math.ceil((high + (high - low) * 0.08) / step) * step;
  const pos = (v: number) => `${Math.max(0, Math.min(100, ((v - scaleMin) / (scaleMax - scaleMin)) * 100))}%`;
  const ticks = Array.from({ length: Math.round((scaleMax - scaleMin) / step) + 1 }, (_, i) => scaleMin + i * step);
  return (
    <div className="boxplot" role="img" aria-label={`Middle half of days between ${fmt(d.p25)} and ${fmt(d.p75)} ${metric.unit}, median ${fmt(d.median)}`}>
      <div className="bp-plot">
        <div className="bp-track">
          <div className="bp-whisker" style={{ left: pos(d.p5), width: `calc(${pos(d.p95)} - ${pos(d.p5)})` }} />
          <div className="bp-cap" style={{ left: pos(d.p5) }} title={`P5: ${fmt(d.p5)}`} />
          <div className="bp-cap" style={{ left: pos(d.p95) }} title={`P95: ${fmt(d.p95)}`} />
          <div className="bp-box" style={{ left: pos(d.p25), width: `calc(${pos(d.p75)} - ${pos(d.p25)})` }} title={`Q1–Q3: ${fmt(d.p25)}–${fmt(d.p75)}`} />
          {threshold > 0 && <div className="bp-minimum" style={{ left: pos(threshold) }} title={`Daily minimum: ${fmt(threshold)}`} />}
          <div className="bp-median" style={{ left: pos(d.median) }} title={`Median: ${fmt(d.median)}`} />
          <div className="bp-mean" style={{ left: pos(d.mean) }} title={`Average: ${fmt(d.mean)}`} />
        </div>
        <div className="bp-axis">{ticks.map((t) => <span key={t} style={{ left: pos(t) }}>{fmtK(t)}</span>)}</div>
      </div>
      <div className="bp-legend">
        <span><i className="k-cap" />P5 <b>{fmtK(d.p5)}</b></span>
        <span><i className="k-box" />Q1 <b>{fmtK(d.p25)}</b></span>
        <span><i className="k-median" />Median <b>{fmtK(d.median)}</b></span>
        <span><i className="k-box" />Q3 <b>{fmtK(d.p75)}</b></span>
        <span><i className="k-cap" />P95 <b>{fmtK(d.p95)}</b></span>
        <span><i className="k-mean" />Average <b>{fmtK(d.mean)}</b></span>
        {threshold > 0 && <span><i className="k-minimum" />Daily minimum <b>{fmtK(threshold)}</b></span>}
      </div>
    </div>
  );
}

export function Percentiles({ days, previous, minimum, metric }: PercentilesProps) {
  const other = metric.key === 'steps' ? METRICS.calories : METRICS.steps;
  const main = distributionOf(days, metric);
  const before = distributionOf(previous, metric);
  const secondary = distributionOf(days, other);
  if (!main) return null;
  const extremes: Partial<Record<keyof Distribution, ActivityDay | null>> = { min: extremeDay(days, metric, false), max: extremeDay(days, metric, true) };
  return (
    <section className="panel">
      <div className="panel-head"><h2>Percentiles</h2><span className="muted small">{metric.unit}, selected period · box = middle half of days, whiskers = P5–P95, dot = average</span></div>
      <BoxPlot d={main} threshold={metric.minimum(minimum)} metric={metric} />
      <div className="scroll">
        <table>
          <thead><tr><th>Statistic</th><th className="num">{metric.label}</th>{before && <th className="num">Previous period</th>}{before && <th className="num">Change</th>}{secondary && <th className="num">{other.label}</th>}<th className="hide-narrow">Meaning</th><th>Date</th></tr></thead>
          <tbody>
            {ROWS.map((row) => {
              const now = value(main, row.key);
              const then = before ? value(before, row.key) : NaN;
              const change = then ? (now / then - 1) * 100 : NaN;
              return (
                <tr key={row.key} className={row.key === 'median' ? 'em' : undefined}>
                  <td className="nowrap">{row.label}</td>
                  <td className="num">{fmt(now)}</td>
                  {before && <td className="num muted">{fmt(then)}</td>}
                  {before && <td className={`num ${Number.isNaN(change) || Math.abs(change) < 0.5 ? 'muted' : change > 0 ? 'up' : 'down'}`}>{Number.isNaN(change) ? '—' : `${change > 0 ? '+' : ''}${change.toFixed(0)}%`}</td>}
                  {secondary && <td className="num">{fmt(value(secondary, row.key))}</td>}
                  <td className="muted hide-narrow">{row.hint}</td>
                  <td className="nowrap">{row.key in extremes ? <ExtremeDate day={extremes[row.key] ?? null} /> : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
