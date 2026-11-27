import type { ActivityDay, DailyMinimum } from '../types/activity';
import { addDays, DAY_MS, daysBetween, fmtDate, isoDate, parseDate, weekdayIndex } from './format';
import { daysWithMetric, type MetricInfo } from './metric';

export type PeriodKey = 'last30' | 'last90' | 'last365' | 'ytd' | 'all' | 'custom' | `y${number}`;

export interface Period {
  start: Date;
  end: Date;
  previous: { start: Date; end: Date } | null;
  label: string;
}

export interface PeriodStats {
  days: number;
  total: number;
  average: number;
  median: number;
  reached: number;
  p25: number;
  p75: number;
  best: ActivityDay | null;
  averageSteps: number;
  averageCalories: number;
  caloriesPer1k: number;
  weekdayAverage: number;
  weekendAverage: number;
}

export interface Streak {
  length: number;
  start?: string;
  end?: string;
}

export const sum = (values: number[]) => values.reduce((total, v) => total + v, 0);
export const average = (values: number[]) => values.length ? sum(values) / values.length : NaN;

// Linear interpolation between closest ranks (the same method as Excel's PERCENTILE.INC).
export function percentile(values: number[], p: number): number {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (sorted.length - 1) * p;
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  return sorted[lower]! + (sorted[upper]! - sorted[lower]!) * (rank - lower);
}

export const median = (values: number[]) => percentile(values, 0.5);

export interface Distribution {
  min: number;
  p5: number;
  p10: number;
  p25: number;
  median: number;
  p75: number;
  p90: number;
  p95: number;
  max: number;
  mean: number;
}

export function distribution(values: number[]): Distribution {
  return { min: Math.min(...values), p5: percentile(values, 0.05), p10: percentile(values, 0.1), p25: percentile(values, 0.25), median: percentile(values, 0.5), p75: percentile(values, 0.75), p90: percentile(values, 0.9), p95: percentile(values, 0.95), max: Math.max(...values), mean: average(values) };
}

export function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group) group.push(item); else groups.set(k, [item]);
  }
  return groups;
}

export function reachedMinimum(day: ActivityDay, minimum: DailyMinimum): boolean {
  return (minimum.steps > 0 && day.steps >= minimum.steps) || (minimum.calories > 0 && day.calories != null && day.calories >= minimum.calories);
}

export function hasMinimum(minimum: DailyMinimum): boolean {
  return minimum.steps > 0 || minimum.calories > 0;
}

export function describeMinimum(minimum: DailyMinimum): string {
  const parts = [minimum.steps > 0 ? `${minimum.steps.toLocaleString('en-US')} steps` : '', minimum.calories > 0 ? `${minimum.calories} kcal` : ''].filter(Boolean);
  return parts.length ? parts.join(' or ') : 'off';
}

export function resolvePeriod(key: PeriodKey, days: ActivityDay[], custom?: { from: string; to: string }): Period {
  const first = parseDate(days[0]!.date);
  const end = parseDate(days[days.length - 1]!.date);
  if (key === 'custom' && custom) {
    const [from, to] = custom.from <= custom.to ? [custom.from, custom.to] : [custom.to, custom.from];
    const start = parseDate(from), stop = parseDate(to);
    const length = daysBetween(from, to) + 1;
    const short = (s: string, withYear: boolean) => parseDate(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) });
    const label = from === to ? fmtDate(from) : `${short(from, from.slice(0, 4) !== to.slice(0, 4))} – ${short(to, true)}`;
    return { start, end: stop, previous: { start: addDays(start, -length), end: addDays(start, -1) }, label };
  }
  const lastN = ({ last30: 30, last90: 90, last365: 365 } as Record<string, number>)[key];
  if (lastN) return { start: addDays(end, -lastN + 1), end, previous: { start: addDays(end, -2 * lastN + 1), end: addDays(end, -lastN) }, label: `the last ${lastN} days` };
  if (key === 'ytd') {
    const start = new Date(end.getFullYear(), 0, 1);
    const previousStart = new Date(end.getFullYear() - 1, 0, 1);
    return { start, end, previous: { start: previousStart, end: addDays(previousStart, Math.round((end.getTime() - start.getTime()) / DAY_MS)) }, label: `${end.getFullYear()} so far` };
  }
  if (key.startsWith('y')) {
    const year = Number(key.slice(1));
    return { start: new Date(year, 0, 1), end: new Date(year, 11, 31), previous: { start: new Date(year - 1, 0, 1), end: new Date(year - 1, 11, 31) }, label: String(year) };
  }
  return { start: first, end, previous: null, label: 'all time' };
}

export function inRange(days: ActivityDay[], range: { start: Date; end: Date }): ActivityDay[] {
  const from = isoDate(range.start), to = isoDate(range.end);
  return days.filter((d) => d.date >= from && d.date <= to);
}

export function computeStats(days: ActivityDay[], minimum: DailyMinimum, metric: MetricInfo): PeriodStats {
  const measured = daysWithMetric(days, metric.key);
  const values = measured.map((d) => metric.value(d));
  const withCalories = days.filter((d) => d.calories != null);
  const isWeekend = (d: ActivityDay) => weekdayIndex(parseDate(d.date)) >= 5;
  return {
    days: days.length,
    total: sum(values),
    average: average(values),
    median: median(values),
    reached: days.filter((d) => reachedMinimum(d, minimum)).length,
    p25: percentile(values, 0.25),
    p75: percentile(values, 0.75),
    best: measured.reduce<ActivityDay | null>((best, d) => (!best || metric.value(d) > metric.value(best) ? d : best), null),
    averageSteps: average(days.map((d) => d.steps)),
    averageCalories: average(withCalories.map((d) => d.calories!)),
    caloriesPer1k: sum(withCalories.map((d) => d.calories!)) / sum(withCalories.map((d) => d.steps)) * 1000,
    weekdayAverage: average(measured.filter((d) => !isWeekend(d)).map((d) => metric.value(d))),
    weekendAverage: average(measured.filter((d) => isWeekend(d)).map((d) => metric.value(d))),
  };
}

export function streaks(days: ActivityDay[], minimum: DailyMinimum): { longest: Streak; current: Streak } {
  let longest: Streak = { length: 0 };
  let run = null as Streak | null;
  let previous: string | null = null;
  for (const day of days) {
    const consecutive = previous !== null && daysBetween(previous, day.date) === 1;
    if (reachedMinimum(day, minimum)) {
      const continued: Streak | null = consecutive ? run : null;
      run = continued ? { length: continued.length + 1, start: continued.start, end: day.date } : { length: 1, start: day.date, end: day.date };
      if (run.length > longest.length) longest = run;
    } else run = null;
    previous = day.date;
  }
  return { longest, current: run && run.end === days[days.length - 1]?.date ? run : { length: 0 } };
}

// The window is the last `window` days that have data, so a missing entry does not shrink it; it looks back at most twice as far so a long gap is not bridged.
export function trailingWindowDates(date: string, valueByDate: Map<string, number>, window: number): string[] {
  const start = parseDate(date);
  const dates: string[] = [];
  for (let i = 0; i < window * 2 && dates.length < window; i++) { const d = isoDate(addDays(start, -i)); if (valueByDate.has(d)) dates.push(d); }
  return dates;
}

// Median rather than mean so that single outlier days (cycling, hikes) do not lift the line for the whole window.
export function rollingMedian(days: ActivityDay[], valueByDate: Map<string, number>, window: number): (number | null)[] {
  return days.map((day) => {
    const values = trailingWindowDates(day.date, valueByDate, window).map((d) => valueByDate.get(d)!);
    return values.length ? Math.round(median(values)) : null;
  });
}

export function weekStart(date: string): string {
  const d = parseDate(date);
  return isoDate(addDays(d, -weekdayIndex(d)));
}
