import { Chart, type ChartConfiguration, type Scale, type TooltipItem, type TooltipModel } from 'chart.js';
import { useEffect, useRef } from 'react';
import type { ActivityDay, DailyMinimum } from '../types/activity';
import { useChart } from '../hooks/useChart';
import { fmt, fmtDate, fmtK, fmtPct, MONTHS, parseDate, shortDevice, WEEKDAYS, weekdayIndex } from '../lib/format';
import { daysWithMetric, type MetricInfo } from '../lib/metric';
import { average, groupBy, hasMinimum, median, percentile, reachedMinimum, rollingMedian, sum, trailingWindowDates } from '../lib/stats';

export interface ChartColors {
  ink: string;
  muted: string;
  line: string;
  accent: string;
  warm: string;
  blue: string;
  miss: string;
}

function cssColor(name: string): string {
  const probe = document.createElement('span');
  probe.style.color = `var(${name})`;
  document.body.appendChild(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}

export function readChartColors(): ChartColors {
  return { ink: cssColor('--ink'), muted: cssColor('--muted'), line: cssColor('--line'), accent: cssColor('--accent'), warm: cssColor('--warm'), blue: cssColor('--blue'), miss: cssColor('--miss-2') };
}

export function alpha(color: string, a: number): string {
  const m = color.match(/\d+(\.\d+)?/g);
  return m && m.length >= 3 ? `rgba(${m[0]},${m[1]},${m[2]},${a})` : color;
}

// Legend swatches are plain squares in the series color; Chart.js would otherwise draw dashed series as hard-to-read dashed boxes.
function legend(c: ChartColors, display = true) {
  const setCursor = (cursor: string) => (event: { native: Event | null }) => { const canvas = event.native?.target; if (canvas instanceof HTMLCanvasElement) canvas.style.cursor = cursor; };
  return { display, align: 'end' as const, onHover: setCursor('pointer'), onLeave: setCursor('default'), labels: { color: c.muted, boxWidth: 10, boxHeight: 10, padding: 14, generateLabels: (chart: Chart) => Chart.defaults.plugins.legend.labels.generateLabels(chart).map((item) => { const dataset = chart.data.datasets[item.datasetIndex ?? 0] as { type?: string; backgroundColor?: unknown; borderColor?: unknown } | undefined; const isLine = (dataset?.type ?? (chart.config as { type?: string }).type) === 'line'; const own = isLine ? dataset?.borderColor : dataset?.backgroundColor; const color = typeof own === 'string' ? own : c.accent; return { ...item, fillStyle: color, strokeStyle: color, lineWidth: 0, lineDash: [] }; }) } };
}

// The highlighted year is drawn on top through its dataset order, which would otherwise also move it to the front of the legend.
function chronologicalLegend(c: ChartColors) {
  const base = legend(c);
  return { ...base, labels: { ...base.labels, sort: (a: { datasetIndex?: number }, b: { datasetIndex?: number }) => (a.datasetIndex ?? 0) - (b.datasetIndex ?? 0) } };
}

// Series are listed in drawing order, except the minimum, which goes last as a reference rather than data.
function minimumLastLegend(c: ChartColors) {
  const base = legend(c);
  type Item = { datasetIndex?: number; text: string };
  const rank = (item: Item, data: { datasets: { order?: number }[] }) => (item.text.startsWith('Minimum') ? 100 : 0) + (data.datasets[item.datasetIndex ?? 0]?.order ?? 0);
  return { ...base, labels: { ...base.labels, sort: (a: Item, b: Item, data: { datasets: { order?: number }[] }) => rank(a, data) - rank(b, data) } };
}

function xScale(c: ChartColors, extra: object = {}) {
  return { ticks: { color: c.muted, maxRotation: 0, autoSkip: true, maxTicksLimit: 8 }, grid: { display: false }, border: { color: c.line }, ...extra };
}

function yScale(c: ChartColors, extra: object = {}) {
  return { beginAtZero: true, ticks: { color: c.muted, callback: (v: string | number) => fmtK(Number(v)), maxTicksLimit: 6 }, grid: { color: c.line }, border: { display: false }, ...extra };
}

const baseOptions = { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index' as const, intersect: false } };
const tooltip = (callbacks: object) => ({ padding: 10, callbacks });

function minimumLine(labels: unknown[], minimum: DailyMinimum, metric: MetricInfo, c: ChartColors) {
  const threshold = metric.minimum(minimum);
  return threshold > 0 ? [{ type: 'line' as const, label: `Minimum (${fmt(threshold)} ${metric.unit})`, data: labels.map(() => threshold), borderColor: c.warm, borderWidth: 1.5, borderDash: [2, 3], pointRadius: 0, order: 0 }] : [];
}

function tipLine(parent: HTMLElement, text: string, className?: string, bold?: string): HTMLElement {
  const line = document.createElement('div');
  if (className) line.className = className;
  if (bold) { const b = document.createElement('b'); b.textContent = bold; line.append(b); }
  line.append(text);
  parent.append(line);
  return line;
}

const TREND_DATASET = 1;

// Renders the same tooltip as the calendar heatmap instead of Chart.js's canvas one. With the daily values hidden it describes the trend line instead.
function dayTooltip(days: ActivityDay[], minimum: DailyMinimum, metric: MetricInfo, medianWindow: number, valueByDate: Map<string, number>) {
  return ({ chart, tooltip }: { chart: Chart; tooltip: TooltipModel<'bar'> }) => {
    const host = chart.canvas.parentElement;
    if (!host) return;
    let tip = host.querySelector<HTMLDivElement>(':scope > .heat-tip');
    const point = tooltip.dataPoints?.[0];
    const day = point ? days[point.dataIndex] : undefined;
    const dailyShown = chart.isDatasetVisible(0);
    const trendValue = point ? chart.data.datasets[TREND_DATASET]?.data[point.dataIndex] : undefined;
    const trendShown = chart.isDatasetVisible(TREND_DATASET) && typeof trendValue === 'number';
    if (tooltip.opacity === 0 || !point || !day || (!dailyShown && !trendShown)) { tip?.remove(); return; }
    if (!tip) { tip = document.createElement('div'); tip.className = 'heat-tip'; tip.setAttribute('role', 'tooltip'); host.append(tip); }
    tip.replaceChildren();
    let anchor: number;
    if (dailyShown) {
      tipLine(tip, fmtDate(day.date));
      tipLine(tip, ` steps${day.calories != null ? ` · ${fmt(day.calories)} kcal` : ''}`, undefined, fmt(day.steps));
      const reached = reachedMinimum(day, minimum);
      if (hasMinimum(minimum)) tipLine(tip, reached ? 'Daily minimum reached' : 'Daily minimum missed', reached ? 'ok' : 'miss');
      if (day.note) tipLine(tip, day.note);
      tipLine(tip, shortDevice(day.device)).style.opacity = '0.7';
      const value = chart.data.datasets[0]?.data[point.dataIndex];
      anchor = typeof value === 'number' ? value : 0;
    } else {
      const value = trendValue as number;
      const counted = trailingWindowDates(day.date, valueByDate, medianWindow);
      tipLine(tip, ` ${metric.unit}`, undefined, fmt(value));
      tipLine(tip, `${fmtDate(counted[counted.length - 1] ?? day.date)} → ${fmtDate(day.date)}`).style.opacity = '0.7';
      anchor = value;
    }
    const y = chart.scales.y?.getPixelForValue(anchor) ?? tooltip.caretY;
    const half = tip.offsetWidth / 2;
    tip.style.left = `${Math.min(Math.max(tooltip.caretX, half), host.clientWidth - half)}px`;
    tip.style.top = `${Math.max(y, chart.chartArea.top)}px`;
  };
}

interface ChartProps {
  days: ActivityDay[];
  minimum: DailyMinimum;
  metric: MetricInfo;
  colors: ChartColors;
}

export function DailyChart({ days: rawDays, allDays, minimum, metric, colors: c, medianWindow }: ChartProps & { allDays: ActivityDay[]; medianWindow: number }) {
  const ref = useChart(() => {
    const days = daysWithMetric(rawDays, metric.key);
    const v = metric.value;
    const valueByDate = new Map(daysWithMetric(allDays, metric.key).map((d) => [d.date, v(d)]));
    // Up to 90 days each day is a bar; beyond that the daily line is mostly noise, so it starts hidden (the legend shows it again) and the rolling median carries the chart. Lines need no zero baseline, so the axis fits whatever is visible.
    const asBars = days.length <= 90;
    const long = days.length > 400;
    const labels = days.map((d) => d.date);
    const daily = asBars
      ? { type: 'bar' as const, label: metric.label, data: days.map((d) => v(d)), backgroundColor: alpha(c.muted, 0.35), borderRadius: 2, order: 3 }
      : { type: 'line' as const, label: metric.label, data: days.map((d) => v(d)), borderColor: alpha(c.muted, 0.35), borderWidth: 1, pointRadius: 0, order: 3, hidden: true };
    const datasets = [daily, { type: 'line' as const, label: `Trend (${medianWindow}-day median)`, data: rollingMedian(days, valueByDate, medianWindow), borderColor: c.blue, borderWidth: 2.5, pointRadius: 0, order: 1 }, ...minimumLine(labels, minimum, metric, c)];
    return { type: 'bar', data: { labels, datasets }, options: { ...baseOptions, plugins: { legend: minimumLastLegend(c), tooltip: { enabled: false, external: dayTooltip(days, minimum, metric, medianWindow, valueByDate) } }, scales: { x: xScale(c, { ticks: { color: c.muted, maxRotation: 0, autoSkip: true, maxTicksLimit: 8, callback: function (this: Scale, value: string | number) { const d = parseDate(String(this.getLabelForValue(Number(value)))); return long ? `${MONTHS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}` : `${d.getDate()} ${MONTHS[d.getMonth()]}`; } } }), y: yScale(c, asBars ? {} : { beginAtZero: false }) } } } as ChartConfiguration;
  }, [rawDays, allDays, minimum, metric, c, medianWindow]);
  const box = useRef<HTMLDivElement>(null);
  // The tooltip lives outside the canvas, so a rebuilt chart would otherwise leave the old one on screen.
  useEffect(() => { const host = box.current; return () => host?.querySelector(':scope > .heat-tip')?.remove(); }, [rawDays, allDays, minimum, metric, c, medianWindow]);
  return <div ref={box} className="chart tall"><canvas ref={ref} role="img" aria-label={`Daily ${metric.unit} with a rolling median`} /></div>;
}

export function WeekdayChart({ days: rawDays, metric, colors: c }: ChartProps) {
  const ref = useChart(() => {
    const groups = WEEKDAYS.map(() => [] as number[]);
    for (const d of daysWithMetric(rawDays, metric.key)) groups[weekdayIndex(parseDate(d.date))]!.push(metric.value(d));
    const means = groups.map((g) => Math.round(average(g)) || 0);
    const medians = groups.map((g) => Math.round(median(g)) || 0);
    const top = Math.max(...means);
    return { type: 'bar', data: { labels: WEEKDAYS, datasets: [
      { type: 'bar', label: 'Average', data: means, backgroundColor: means.map((v) => v === top ? c.accent : alpha(c.accent, 0.3)), borderRadius: 4, order: 2 },
      { type: 'line', label: 'Median', data: medians, borderColor: c.ink, backgroundColor: c.ink, showLine: false, pointRadius: 12, pointStyle: 'line', pointBorderWidth: 3, order: 1 },
    ] }, options: { ...baseOptions, plugins: { legend: legend(c), tooltip: tooltip({ label: (item: TooltipItem<'bar'>) => ` ${item.dataset.label}: ${fmt(item.parsed.y)} ${metric.unit}`, afterBody: (items: TooltipItem<'bar'>[]) => `${groups[items[0]?.dataIndex ?? 0]?.length ?? 0} days` }) }, scales: { x: xScale(c), y: yScale(c) } } } as ChartConfiguration;
  }, [rawDays, metric, c]);
  return <div className="chart"><canvas ref={ref} role="img" aria-label={`Average and median ${metric.unit} by day of week`} /></div>;
}

export function HistogramChart({ days: rawDays, minimum, metric, colors: c }: ChartProps) {
  const ref = useChart(() => {
    const values = daysWithMetric(rawDays, metric.key).map((d) => metric.value(d));
    const size = metric.bucket;
    const threshold = metric.minimum(minimum);
    const top = Math.min(Math.ceil((Math.max(...values) + 1) / size), 13);
    const buckets = Array.from({ length: top }, () => 0);
    for (const v of values) buckets[Math.min(Math.floor(v / size), top - 1)]!++;
    const label = (v: number) => metric.key === 'steps' ? `${v / 1000}k` : String(v);
    const labels = buckets.map((_, i) => i === top - 1 ? `${label(i * size)}+` : `${label(i * size)}–${label((i + 1) * size)}`);
    return { type: 'bar', data: { labels, datasets: [{ label: 'Days', data: buckets, backgroundColor: buckets.map((_, i) => threshold <= 0 || (i + 1) * size > threshold ? c.accent : alpha(c.muted, 0.35)), borderRadius: 4 }] }, options: { ...baseOptions, plugins: { legend: legend(c, false), tooltip: tooltip({ label: (item: TooltipItem<'bar'>) => ` ${item.parsed.y} days (${fmtPct((item.parsed.y ?? 0) / values.length)})` }) }, scales: { x: xScale(c, { ticks: { color: c.muted, maxRotation: 0, autoSkip: true } }), y: yScale(c, { ticks: { color: c.muted, precision: 0, maxTicksLimit: 6 } }) } } } as ChartConfiguration;
  }, [rawDays, minimum, metric, c]);
  return <div className="chart"><canvas ref={ref} role="img" aria-label={`Number of days per ${metric.unit} range`} /></div>;
}

interface YearSummary {
  year: string;
  mean: number;
  median: number;
  p25: number;
  p75: number;
  reached: number;
  days: number;
  total: number;
}

function summarizeYears(rawDays: ActivityDay[], minimum: DailyMinimum, metric: MetricInfo): YearSummary[] {
  return [...groupBy(daysWithMetric(rawDays, metric.key), (d) => d.date.slice(0, 4))].map(([year, group]) => { const values = group.map((d) => metric.value(d)); return { year, mean: average(values), median: median(values), p25: percentile(values, 0.25), p75: percentile(values, 0.75), reached: group.filter((d) => reachedMinimum(d, minimum)).length / group.length, days: group.length, total: sum(values) }; });
}

export function YearlyChart({ days: rawDays, minimum, metric, colors: c }: ChartProps) {
  const years = summarizeYears(rawDays, minimum, metric);
  const ref = useChart(() => {
    const labels = years.map((y) => y.year);
    return { type: 'bar', data: { labels, datasets: [
      { type: 'bar', label: 'Median', data: years.map((y) => Math.round(y.median)), backgroundColor: c.accent, borderRadius: 4, order: 2 },
      { type: 'bar', label: 'Average', data: years.map((y) => Math.round(y.mean)), backgroundColor: alpha(c.accent, 0.35), borderRadius: 4, order: 2 },
      ...minimumLine(labels, minimum, metric, c),
    ] }, options: { ...baseOptions, plugins: { legend: legend(c), tooltip: tooltip({ label: (item: TooltipItem<'bar'>) => ` ${item.dataset.label}: ${fmt(item.parsed.y)} ${metric.unit}`, afterBody: (items: TooltipItem<'bar'>[]) => { const y = years[items[0]?.dataIndex ?? 0]; return y ? [`Typical range (P25–P75): ${fmt(y.p25)}–${fmt(y.p75)}`, `Minimum reached on ${fmtPct(y.reached)} of ${fmt(y.days)} days`, `${fmtK(y.total)} ${metric.unit} in total`] : []; } }) }, scales: { x: xScale(c), y: yScale(c) } } } as ChartConfiguration;
  }, [rawDays, minimum, metric, c]);
  return (
    <>
      <div className="chart short"><canvas ref={ref} role="img" aria-label={`Median and average ${metric.unit} per year`} /></div>
      <div className="year-strip" style={{ gridTemplateColumns: `repeat(${years.length}, minmax(0, 1fr))` }}>
        {years.map((y) => (
          <div key={y.year}>
            <div className="ys-year">{y.year}</div>
            {hasMinimum(minimum) ? <>
              <div className="ys-main" title="Share of days at the daily minimum">{fmtPct(y.reached)}</div>
              <div className="ys-sub">at minimum</div>
              <div className="ys-sub" title="Typical range (P25–P75)">{fmtK(y.p25)}–{fmtK(y.p75)}</div>
            </> : <>
              <div className="ys-main" title="Typical range (P25–P75)">{fmtK(y.p25)}–{fmtK(y.p75)}</div>
              <div className="ys-sub">typical range</div>
            </>}
            <div className="ys-sub">{fmt(y.days)} days</div>
          </div>
        ))}
      </div>
    </>
  );
}

export function SeasonChart({ days: rawDays, metric, colors: c, highlightYear }: ChartProps & { highlightYear: string }) {
  const ref = useChart(() => {
    const days = daysWithMetric(rawDays, metric.key);
    const years = [...new Set(days.map((d) => d.date.slice(0, 4)))].sort();
    const highlighted = years.includes(highlightYear) ? highlightYear : years[years.length - 1];
    const values: number[] = [];
    const datasets = years.map((year, i) => {
      const byMonth = groupBy(days.filter((d) => d.date.startsWith(year)), (d) => String(Number(d.date.slice(5, 7)) - 1));
      const data = MONTHS.map((_, m) => { const g = byMonth.get(String(m)); return g ? Math.round(average(g.map((d) => metric.value(d)))) : null; });
      values.push(...data.filter((v): v is number => v !== null));
      const isHighlighted = year === highlighted;
      const color = isHighlighted ? c.accent : alpha(c.ink, 0.15 + 0.45 * (i / Math.max(1, years.length - 1)));
      return { label: year, data, borderColor: color, backgroundColor: color, borderWidth: isHighlighted ? 3 : 1.5, pointRadius: isHighlighted ? 3 : 0, order: isHighlighted ? 0 : 1 };
    });
    const unit = metric.key === 'steps' ? 1000 : 50;
    const min = Math.max(unit / 10, Math.floor(Math.min(...values) / unit) * unit), max = Math.ceil(Math.max(...values) / unit) * unit;
    const step = (max - min) / unit > 8 ? unit * 2 : unit;
    return { type: 'line', data: { labels: MONTHS, datasets }, options: { ...baseOptions, plugins: { legend: chronologicalLegend(c), tooltip: tooltip({ label: (item: TooltipItem<'line'>) => ` ${item.dataset.label}: ${fmt(item.parsed.y)} ${metric.unit}` }) }, scales: { x: xScale(c), y: { type: 'logarithmic', min, max, grid: { color: c.line }, border: { display: false }, ticks: { color: c.muted, autoSkip: false, callback: (v: string | number) => fmtK(Number(v)) }, afterBuildTicks: (axis: Scale) => { const ticks = []; for (let v = min; v <= max; v += step) ticks.push({ value: v }); axis.ticks = ticks; } } } } } as ChartConfiguration;
  }, [rawDays, metric, c, highlightYear]);
  return <div className="chart"><canvas ref={ref} role="img" aria-label={`Average ${metric.unit} by month for each year`} /></div>;
}
