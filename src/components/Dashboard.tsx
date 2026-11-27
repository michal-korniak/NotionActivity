import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { LogOut, Moon, RefreshCw, Sun } from 'lucide-react';
import type { ActivityDay, DailyMinimum } from '../types/activity';
import type { ActivityController } from '../hooks/useActivity';
import type { Theme } from '../hooks/useTheme';
import { usePref } from '../hooks/usePref';
import { fmt, fmtDate, fmtK, fmtPct, isoDate, monthName, shortDevice } from '../lib/format';
import { daysWithMetric, METRICS, type Metric, type MetricInfo } from '../lib/metric';
import { average, computeStats, describeMinimum, groupBy, hasMinimum, inRange, median, reachedMinimum, resolvePeriod, streaks, sum, weekStart, type PeriodKey, type PeriodStats } from '../lib/stats';
import { DailyChart, HistogramChart, readChartColors, SeasonChart, WeekdayChart, YearlyChart, type ChartColors } from './charts';
import { Heatmap } from './Heatmap';
import { Percentiles } from './Percentiles';

interface DashboardProps {
  controller: ActivityController;
  theme: Theme;
  onToggleTheme: () => void;
}

const LATEST_DEVICE = 'latest';
const ALL_DEVICES = 'all';
const MEDIAN_WINDOWS = [7, 30, 90];
const STEP_OPTIONS =[0, ...Array.from({ length: 15 }, (_, i) => (i + 2) * 1000)];
const CALORIE_OPTIONS = [0, ...Array.from({ length: 15 }, (_, i) => (i + 2) * 50)];

function Delta({ now, before, points, compact, range }: { now: number; before: number | null | undefined; points?: boolean; compact?: boolean; range?: { start: Date; end: Date } | null }) {
  if (before == null || Number.isNaN(before) || Number.isNaN(now) || (!points && before === 0)) return null;
  const change = points ? (now - before) * 100 : (now / before - 1) * 100;
  const suffix = compact ? '' : ` vs previous period${range ? ` (${formatRange(range)})` : ''}`;
  if (Math.abs(change) < 0.5) return <span>no change{suffix}</span>;
  return <span><span className={change > 0 ? 'up' : 'down'}>{change > 0 ? '▲' : '▼'} {Math.abs(change).toFixed(0)}{points ? ' pp' : '%'}</span>{suffix}</span>;
}

function formatRange({ start, end }: { start: Date; end: Date }): string {
  const short = (d: Date, withYear: boolean) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) });
  return `${short(start, start.getFullYear() !== end.getFullYear())} – ${short(end, true)}`;
}

function Kpi({ label, value, children }: { label: string; value: ReactNode; children?: ReactNode }) {
  return <div className="kpi"><div className="label">{label}</div><div className="value">{value}</div><div className="sub">{children ?? ' '}</div></div>;
}

function Panel({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return <section className="panel"><div className="panel-head"><h2>{title}</h2>{hint && <span className="muted small">{hint}</span>}</div>{children}</section>;
}

function Records({ days: rawDays, minimum, metric }: { days: ActivityDay[]; minimum: DailyMinimum; metric: MetricInfo }) {
  const days = daysWithMetric(rawDays, metric.key);
  if (!days.length) return <p className="muted small">No data.</p>;
  const v = metric.value;
  const best = days.reduce((b, d) => (v(d) > v(b) ? d : b), days[0]!);
  const weeks = [...groupBy(days, (d) => weekStart(d.date))].map(([key, group]) => ({ key, total: sum(group.map((d) => v(d))) }));
  const bestWeek = weeks.reduce((b, w) => (w.total > b.total ? w : b), weeks[0]!);
  const months = [...groupBy(days, (d) => d.date.slice(0, 7))].filter(([, group]) => group.length >= 20).map(([key, group]) => ({ key, median: median(group.map((d) => v(d))) }));
  const bestMonth = months.reduce((b, m) => (m.median > b.median ? m : b), months[0] ?? { key: '—', median: NaN });
  const worstMonth = months.reduce((b, m) => (m.median < b.median ? m : b), months[0] ?? { key: '—', median: NaN });
  const longest = streaks(rawDays, minimum).longest;
  const items: [string, string, string][] = [
    ['Best day', `${fmt(v(best))} ${metric.unit}`, `${fmtDate(best.date)}${best.note ? ` · ${best.note}` : ''}`],
    ['Best week (Mon–Sun)', `${fmt(bestWeek.total)} ${metric.unit}`, `week of ${fmtDate(bestWeek.key)}`],
    ['Best month (median day)', fmt(bestMonth.median), monthName(bestMonth.key)],
    ['Quietest month (median day)', fmt(worstMonth.median), monthName(worstMonth.key)],
    ...(hasMinimum(minimum) ? [['Longest streak at minimum', `${longest.length} days`, longest.start ? `${fmtDate(longest.start)} → ${fmtDate(longest.end!)}` : 'not reached yet'] as [string, string, string]] : []),
    [`Total ${metric.unit}`, fmtK(sum(days.map((d) => v(d)))), `${fmt(days.length)} days from ${fmtDate(days[0]!.date)}`],
  ];
  return <div className="records">{items.map(([label, value, sub]) => <div key={label} className="record"><div className="label">{label}</div><div className="value">{value}</div><div className="sub">{sub}</div></div>)}</div>;
}

function Devices({ days, minimum }: { days: ActivityDay[]; minimum: DailyMinimum }) {
  const devices = [...groupBy(days, (d) => d.device ?? 'Unknown')].map(([device, group]) => { const calories = group.filter((d) => d.calories != null).map((d) => d.calories!); return { device, from: group[0]!.date, to: group[group.length - 1]!.date, days: group.length, medianSteps: median(group.map((d) => d.steps)), meanSteps: average(group.map((d) => d.steps)), medianCalories: median(calories), meanCalories: average(calories), reached: group.filter((d) => reachedMinimum(d, minimum)).length / group.length }; });
  return (
    <div className="scroll">
      <table>
        <thead><tr><th>Device</th><th>From</th><th>To</th><th className="num">Days</th><th className="num">Median steps</th><th className="num">Avg steps</th><th className="num">Median kcal</th><th className="num">Avg kcal</th>{hasMinimum(minimum) && <th className="num">Minimum reached</th>}</tr></thead>
        <tbody>{devices.map((d) => <tr key={d.device}><td>{d.device}</td><td className="nowrap">{fmtDate(d.from)}</td><td className="nowrap">{fmtDate(d.to)}</td><td className="num">{fmt(d.days)}</td><td className="num">{fmt(d.medianSteps)}</td><td className="num">{fmt(d.meanSteps)}</td><td className="num">{fmt(d.medianCalories)}</td><td className="num">{fmt(d.meanCalories)}</td>{hasMinimum(minimum) && <td className="num">{fmtPct(d.reached)}</td>}</tr>)}</tbody>
      </table>
    </div>
  );
}

function TopDays({ days, metric }: { days: ActivityDay[]; metric: MetricInfo }) {
  const top = [...daysWithMetric(days, metric.key)].sort((a, b) => metric.value(b) - metric.value(a)).slice(0, 10);
  return (
    <div className="scroll">
      <table>
        <thead><tr><th>Date</th><th className="num">Steps</th><th className="num">kcal</th><th>Device</th><th>Note</th></tr></thead>
        <tbody>{top.map((d) => <tr key={d.date}><td className="nowrap"><a href={d.url} target="_blank" rel="noreferrer">{fmtDate(d.date)}</a></td><td className={`num ${metric.key === 'steps' ? 'strong' : ''}`}>{fmt(d.steps)}</td><td className={`num ${metric.key === 'calories' ? 'strong' : ''}`}>{fmt(d.calories)}</td><td className="nowrap">{shortDevice(d.device)}</td><td>{d.note ?? ''}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

function Finding({ stats, previous, label, minimum, metric }: { stats: PeriodStats; previous: PeriodStats | null; label: string; minimum: DailyMinimum; metric: MetricInfo }) {
  const change = previous && !Number.isNaN(previous.average) ? (stats.average / previous.average - 1) * 100 : null;
  return (
    <p className="finding">
      In {label} you averaged <b>{fmt(stats.average)} {metric.unit}</b> a day (median {fmt(stats.median)}){change !== null && <>, {change >= 0 ? 'up' : 'down'} {Math.abs(change).toFixed(0)}% on the period before</>}{hasMinimum(minimum) ? <>, and you reached the daily minimum ({describeMinimum(minimum)}) on <b>{fmtPct(stats.reached / stats.days)}</b> of days</> : ''}.
      {stats.best && <> Best day: <b>{fmtDate(stats.best.date)}</b>, {fmt(metric.value(stats.best))} {metric.unit}{stats.best.note ? ` (${stats.best.note})` : ''}.</>}
    </p>
  );
}

export function Dashboard({ controller, theme, onToggleTheme }: DashboardProps) {
  const { data, loading, error, refresh, disconnect } = controller;
  const source = data?.days ?? [];
  const [periodKey, setPeriodKey] = usePref<string>('period', 'last365');
  const [devicePref, setDevice] = usePref<string>('device-choice', LATEST_DEVICE);
  const [metricKey, setMetricKey] = usePref<string>('metric', 'steps');
  const [medianWindow, setMedianWindow] = usePref<number>('median-window', 30);
  const [minimumSteps, setMinimumSteps] = usePref<number>('minimum-steps', 6000);
  const [minimumCalories, setMinimumCalories] = usePref<number>('minimum-calories', 300);
  const [customFrom, setCustomFrom] = usePref<string>('custom-from', '');
  const [customTo, setCustomTo] = usePref<string>('custom-to', '');
  const [colors, setColors] = useState<ChartColors>(readChartColors);

  // The theme class is toggled in an effect of the parent, which runs after this component's effects; waiting a frame reads the new colors.
  useEffect(() => { const id = requestAnimationFrame(() => setColors(readChartColors())); return () => cancelAnimationFrame(id); }, [theme]);

  const metric = METRICS[(metricKey in METRICS ? metricKey : 'steps') as Metric];
  const minimum = useMemo<DailyMinimum>(() => ({ steps: minimumSteps, calories: minimumCalories }), [minimumSteps, minimumCalories]);
  const devices = useMemo(() => [...groupBy(source, (d) => d.device ?? 'Unknown')].map(([name, group]) => ({ name, from: group[0]!.date.slice(0, 4), to: group[group.length - 1]!.date.slice(0, 4) })), [source]);
  // Until a device is picked, the dashboard shows the watch in use now (the device of the most recent day).
  const device = devicePref === LATEST_DEVICE ? (source[source.length - 1]?.device ?? 'Unknown') : devicePref;
  const all = useMemo(() => device !== ALL_DEVICES && devices.some((d) => d.name === device) ? source.filter((d) => (d.device ?? 'Unknown') === device) : source, [source, device, devices]);
  // Periods come from all data, not the selected device, so switching devices keeps the same dates (a device with no days in them just shows no data).
  const years = useMemo(() => [...new Set(source.map((d) => d.date.slice(0, 4)))].sort().reverse(), [source]);
  const periodOptions: [string, string][] = [['last30', 'Last 30 days'], ['last90', 'Last 90 days'], ['last365', 'Last 365 days'], ['ytd', 'This year'], ...years.map((y): [string, string] => [`y${y}`, y]), ['all', 'All time'], ['custom', 'Custom range…']];
  const activePeriod = (periodOptions.some(([key]) => key === periodKey) ? periodKey : 'last365') as PeriodKey;
  const firstDate = source[0]?.date ?? '';
  const today = isoDate(new Date());
  // Until a range is picked, the custom period covers everything from the first day of data to today.
  const custom = useMemo(() => firstDate ? { from: customFrom || firstDate, to: customTo || today } : undefined, [customFrom, customTo, firstDate, today]);
  const selectPeriod = (key: string) => {
    if (key === 'custom') { setCustomFrom(''); setCustomTo(''); }
    setPeriodKey(key);
  };

  const view = useMemo(() => {
    if (!all.length) return null;
    const period = resolvePeriod(activePeriod, source, custom);
    const days = inRange(all, period);
    const previousDays = period.previous ? inRange(all, period.previous) : [];
    return { period, days, previousDays, stats: days.length ? computeStats(days, minimum, metric) : null, previous: previousDays.length ? computeStats(previousDays, minimum, metric) : null, current: streaks(all, minimum).current, periodLongest: streaks(days, minimum).longest, previousLongest: previousDays.length ? streaks(previousDays, minimum).longest : null };
  }, [all, source, activePeriod, custom, minimum, metric]);

  const stats = view?.stats;
  const previous = view?.previous;
  const isSteps = metric.key === 'steps';

  return (
    <>
      <header className="hero">
        <div className="wrap hero-grid">
          <div>
            <h1>NotionActivity</h1>
            {stats && view ? <Finding stats={stats} previous={previous ?? null} label={view.period.label} minimum={minimum} metric={metric} /> : <p className="finding">{loading ?? (all.length ? 'No data in this period for the selected device.' : 'No data yet.')}</p>}
          </div>
          <div className="hero-figure">
            <div className="hero-actions">
              <button type="button" className="icon-btn" onClick={() => void refresh()} disabled={loading !== null} aria-label="Refresh from Notion" title={loading ?? 'Refresh from Notion'}><RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} /></button>
              <button type="button" className="icon-btn" onClick={onToggleTheme} aria-label={theme === 'dark' ? 'Light theme' : 'Dark theme'} title={theme === 'dark' ? 'Light theme' : 'Dark theme'}>{theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}</button>
              <button type="button" className="icon-btn" onClick={disconnect} aria-label="Disconnect from Notion" title="Disconnect from Notion"><LogOut className="size-4" /></button>
            </div>
            <div className="hero-label">Average {metric.unit} per day, {view?.period.label ?? '—'}</div>
            <div className="hero-value">{fmt(stats?.average)}</div>
            <div className="hero-sub">{stats ? <Delta now={stats.average} before={previous?.average} range={view?.period.previous} /> : ' '}</div>
            <div className="hero-sub small">{loading ?? (data ? `Updated ${new Date(data.fetchedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })} · ${fmt(source.length)} days` : '')}</div>
          </div>
        </div>
        <div className="wrap toolbar">
          <div className="segmented" role="radiogroup" aria-label="Metric">
            {Object.values(METRICS).map((m) => <button key={m.key} type="button" role="radio" aria-checked={metric.key === m.key} className={metric.key === m.key ? 'on' : ''} onClick={() => setMetricKey(m.key)}>{m.label}</button>)}
          </div>
          <label>Period<select value={activePeriod} onChange={(e) => selectPeriod(e.target.value)}>{periodOptions.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          {activePeriod === 'custom' && custom && (
            <>
              <label>From<input type="date" value={custom.from} min={firstDate} max={today} onChange={(e) => e.target.value && setCustomFrom(e.target.value)} /></label>
              <label>To<input type="date" value={custom.to} min={firstDate} max={today} onChange={(e) => e.target.value && setCustomTo(e.target.value)} /></label>
            </>
          )}
          <label className="device-field">Device<select className="device" value={devices.some((d) => d.name === device) ? device : ALL_DEVICES} onChange={(e) => setDevice(e.target.value)}><option value={ALL_DEVICES}>All devices</option>{devices.map((d) => <option key={d.name} value={d.name}>{shortDevice(d.name)} ({d.from === d.to ? d.from : `${d.from}–${d.to}`})</option>)}</select></label>
          <label>Daily minimum: steps<select value={minimumSteps} onChange={(e) => setMinimumSteps(Number(e.target.value))}>{STEP_OPTIONS.map((v) => <option key={v} value={v}>{v ? fmt(v) : 'Off'}</option>)}</select></label>
          <span className="or">or</span>
          <label>calories<select value={minimumCalories} onChange={(e) => setMinimumCalories(Number(e.target.value))}>{CALORIE_OPTIONS.map((v) => <option key={v} value={v}>{v ? `${v} kcal` : 'Off'}</option>)}</select></label>
        </div>
      </header>

      <main className="wrap content">
        {error && <div className="error" role="alert">Could not load data from Notion. {error}</div>}
        {view && stats && (
          <>
            <section className="kpis">
              <Kpi label={`Median day (${metric.unit})`} value={fmt(stats.median)}><Delta now={stats.median} before={previous?.median} /></Kpi>
              <Kpi label={`Total ${metric.unit}`} value={fmtK(stats.total)}>{fmt(stats.days)} days{previous ? <> · <Delta now={stats.total} before={previous.total} /></> : ''}</Kpi>
              {hasMinimum(minimum) ? <><Kpi label="Daily minimum reached" value={fmtPct(stats.reached / stats.days)}>{fmt(stats.reached)} of {fmt(stats.days)} days · <Delta now={stats.reached / stats.days} before={previous ? previous.reached / previous.days : null} points /></Kpi>
              <Kpi label="Current streak" value={`${view.current.length} ${view.current.length === 1 ? 'day' : 'days'}`}>longest in period: {view.periodLongest.length} days{view.previousLongest ? `, before: ${view.previousLongest.length}` : ''}</Kpi></> : <><Kpi label="Daily minimum" value="Off">pick steps or kcal above to track it</Kpi><Kpi label="Days with data" value={fmt(stats.days)}>in the selected period</Kpi></>}
              <Kpi label="Best day" value={stats.best ? `${fmt(metric.value(stats.best))}` : '—'}>{stats.best ? `${fmtDate(stats.best.date)}${stats.best.note ? ` · ${stats.best.note}` : ''}` : ''}</Kpi>
              <Kpi label="Weekdays / weekends" value={`${fmtK(stats.weekdayAverage)} / ${fmtK(stats.weekendAverage)}`}>average {metric.unit}{previous ? <> · <Delta now={stats.weekdayAverage} before={previous.weekdayAverage} compact /> / <Delta now={stats.weekendAverage} before={previous.weekendAverage} compact /></> : ', Mon–Fri / Sat–Sun'}</Kpi>
              <Kpi label="Typical range (P25–P75)" value={`${fmtK(stats.p25)}–${fmtK(stats.p75)}`}>{previous ? `before: ${fmtK(previous.p25)}–${fmtK(previous.p75)}` : `middle half of days, ${metric.unit}`}</Kpi>
              {isSteps
                ? <Kpi label="Average calories" value={`${fmt(stats.averageCalories)} kcal`}>{Number.isNaN(stats.caloriesPer1k) ? '—' : stats.caloriesPer1k.toFixed(1)} kcal per 1,000 steps{previous ? <> · <Delta now={stats.averageCalories} before={previous.averageCalories} compact /></> : ''}</Kpi>
                : <Kpi label="Average steps" value={fmt(stats.averageSteps)}>{Number.isNaN(stats.caloriesPer1k) ? '—' : stats.caloriesPer1k.toFixed(1)} kcal per 1,000 steps{previous ? <> · <Delta now={stats.averageSteps} before={previous.averageSteps} compact /></> : ''}</Kpi>}
            </section>

            <Panel title={`Daily ${metric.unit}`} hint={view.days.length <= 90 ? 'daily values with the trend line' : `click ${metric.label} in the legend to show daily values`}>
              <DailyChart days={view.days} allDays={all} minimum={minimum} metric={metric} colors={colors} medianWindow={MEDIAN_WINDOWS.includes(medianWindow) ? medianWindow : 30} />
              <div className="chart-foot"><label className="inline-field">Trend<select value={medianWindow} onChange={(e) => setMedianWindow(Number(e.target.value))}>{MEDIAN_WINDOWS.map((w) => <option key={w} value={w}>{w}-day median</option>)}</select></label></div>
            </Panel>

            <Heatmap days={all} minimum={minimum} metric={metric} range={view.period} />

            <Percentiles days={view.days} previous={view.previousDays} minimum={minimum} metric={metric} />

            <div className="grid2">
              <Panel title="By day of week" hint={`average and median ${metric.unit}, selected period`}><WeekdayChart days={view.days} minimum={minimum} metric={metric} colors={colors} /></Panel>
              <Panel title="How your days are distributed" hint={`days per ${fmt(metric.bucket)}-${metric.unit} range`}><HistogramChart days={view.days} minimum={minimum} metric={metric} colors={colors} /></Panel>
            </div>
            <div className="grid2">
              <Panel title="Year over year" hint={`median and average ${metric.unit} per day`}><YearlyChart days={all} minimum={minimum} metric={metric} colors={colors} /></Panel>
              <Panel title="Seasonality" hint={`average ${metric.unit} by month, log scale`}><SeasonChart days={all} minimum={minimum} metric={metric} colors={colors} highlightYear={String(view.period.end.getFullYear())} /></Panel>
            </div>
            <div className="grid2">
              <Panel title="Top 10 days" hint={`by ${metric.unit}, selected period`}><TopDays days={view.days} metric={metric} /></Panel>
              <Panel title="Records" hint={`${metric.unit}, selected period`}><Records days={view.days} minimum={minimum} metric={metric} /></Panel>
            </div>
            <Panel title="Devices" hint="selected period and device"><Devices days={view.days} minimum={minimum} /></Panel>
          </>
        )}
      </main>
    </>
  );
}
