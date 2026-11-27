import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { ActivityDay, DailyMinimum } from '../types/activity';
import { addDays, daysBetween, fmt, fmtDate, isoDate, MONTHS, shortDevice, WEEKDAYS, weekdayIndex } from '../lib/format';
import { average, hasMinimum, percentile, reachedMinimum } from '../lib/stats';
import { daysWithMetric, type MetricInfo } from '../lib/metric';

interface HeatmapProps {
  days: ActivityDay[];
  minimum: DailyMinimum;
  metric: MetricInfo;
  range: { start: Date; end: Date };
}

interface Week {
  month: string;
  cells: { date: string; inRange: boolean }[];
}

interface Tip {
  day: ActivityDay | null;
  date: string;
  x: number;
  y: number;
}

const FALLBACK_MINIMUM = { steps: 6000, calories: 300 };

// With the minimum off there is nothing to reach or miss, so days are shaded green by where they fall in the period (lower, middle, upper third).
function levelClass(day: ActivityDay, minimum: DailyMinimum, metric: MetricInfo, thirds: [number, number]): string {
  if (!hasMinimum(minimum)) { const value = metric.value(day); return value < thirds[0] ? 'ok-1' : value < thirds[1] ? 'ok-2' : 'ok-3'; }
  const ratio = metric.value(day) / (metric.minimum(minimum) || metric.minimum(FALLBACK_MINIMUM));
  if (reachedMinimum(day, minimum)) return ratio < 1.25 ? 'ok-1' : ratio < 1.75 ? 'ok-2' : 'ok-3';
  return ratio >= 0.85 ? 'miss-1' : ratio >= 0.6 ? 'miss-2' : 'miss-3';
}

export function Heatmap({ days, minimum, metric, range }: HeatmapProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  const [tip, setTip] = useState<Tip | null>(null);

  useEffect(() => {
    if (!wrap.current) return;
    const observer = new ResizeObserver((entries) => { setWidth(Math.round(entries[0]?.contentRect.width ?? 900)); setTip(null); });
    observer.observe(wrap.current);
    return () => observer.disconnect();
  }, []);

  const byDate = useMemo(() => new Map(days.map((d) => [d.date, d])), [days]);
  const from = isoDate(range.start), to = isoDate(range.end);
  const rangeDays = useMemo(() => days.filter((d) => d.date >= from && d.date <= to), [days, from, to]);
  const cell = Math.max(10, Math.min(20, Math.floor((width - 36) / 54) - 3));

  // Up to about a year is one continuous strip; longer ranges get one strip per calendar year so they stay readable, skipping years without data (e.g. before the selected watch).
  const segments = useMemo(() => {
    const bounds: { label: string; start: Date; end: Date }[] = [];
    if (daysBetween(from, to) <= 371) bounds.push({ label: '', start: range.start, end: range.end });
    else for (let y = range.start.getFullYear(); y <= range.end.getFullYear(); y++) bounds.push({ label: String(y), start: y === range.start.getFullYear() ? range.start : new Date(y, 0, 1), end: y === range.end.getFullYear() ? range.end : new Date(y, 11, 31) });
    return bounds.map(({ label, start, end }) => {
      const first = isoDate(start), last = isoDate(end);
      const weeks: Week[] = [];
      for (let cursor = addDays(start, -weekdayIndex(start)); cursor <= end; cursor = addDays(cursor, 7)) {
        const dates = Array.from({ length: 7 }, (_, i) => addDays(cursor, i));
        const firstOfMonth = dates.find((d) => d.getDate() === 1 && isoDate(d) >= first && isoDate(d) <= last);
        // The first week names its month unless a new month starts within two weeks, where the labels would overlap.
        const month = firstOfMonth ? MONTHS[firstOfMonth.getMonth()]! : weeks.length === 0 && addDays(start, 14 - weekdayIndex(start)).getMonth() === start.getMonth() ? MONTHS[start.getMonth()]! : '';
        weeks.push({ month, cells: dates.map((d) => { const date = isoDate(d); return { date, inRange: date >= first && date <= last }; }) });
      }
      return { label, weeks, hasData: rangeDays.some((d) => d.date >= first && d.date <= last) };
    }).filter((segment, _, all) => all.length === 1 || segment.hasData);
  }, [range.start, range.end, from, to, rangeDays]);

  const showTip = (event: MouseEvent<HTMLDivElement>) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-date]');
    if (!target || !wrap.current) { setTip(null); return; }
    const box = wrap.current.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    const date = target.dataset.date!;
    setTip({ day: byDate.get(date) ?? null, date, x: Math.min(Math.max(rect.left - box.left + rect.width / 2, 90), box.width - 90), y: rect.top - box.top });
  };

  const withMinimum = hasMinimum(minimum);
  const thirds = useMemo<[number, number]>(() => { const values = daysWithMetric(rangeDays, metric.key).map((d) => metric.value(d)); return [percentile(values, 1 / 3), percentile(values, 2 / 3)]; }, [rangeDays, metric]);
  const reachedCount = rangeDays.filter((d) => reachedMinimum(d, minimum)).length;

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Calendar</h2>
        <div className="row">
          <span className="muted small">{rangeDays.length ? `${fmt(rangeDays.length)} days · average ${fmt(average(daysWithMetric(rangeDays, metric.key).map((d) => metric.value(d))))} ${metric.unit}${withMinimum ? ` · minimum reached on ${fmt(reachedCount)} days, missed on ${fmt(rangeDays.length - reachedCount)}` : ''}` : 'no data in this period'}</span>
        </div>
      </div>
      <div ref={wrap} className="heat-wrap" onMouseLeave={() => setTip(null)}>
        <div className="heat-scroll" onScroll={() => setTip(null)}>
        {segments.map((segment) => (
          <div key={segment.label || 'range'} className="heat-segment">
            {segment.label && <div className="heat-year">{segment.label}</div>}
            <div className="heatmap" style={{ gridTemplateRows: `16px repeat(7, ${cell}px)`, gridTemplateColumns: '34px', gridAutoColumns: `${cell}px` }} onMouseOver={showTip} onClick={showTip}>
              <div className="m" />
              {WEEKDAYS.map((w, i) => <div key={w} className="w" style={{ lineHeight: `${cell}px` }}>{i % 2 === 0 ? w : ''}</div>)}
              {segment.weeks.map((week, wi) => [
                <div key={`m${wi}`} className="m">{week.month}</div>,
                ...week.cells.map(({ date, inRange }) => {
                  if (!inRange) return <div key={date} className="d out" />;
                  const day = byDate.get(date);
                  return <div key={date} data-date={date} className={`d ${day && (metric.key === 'steps' || day.calories != null) ? levelClass(day, minimum, metric, thirds) : 'none'} ${tip?.date === date ? 'active' : ''}`} />;
                }),
              ])}
            </div>
          </div>
        ))}
        </div>
        {tip && (
          <div className="heat-tip" style={{ left: tip.x, top: tip.y }} role="tooltip">
            <div>{fmtDate(tip.date)}</div>
            {tip.day ? (
              <>
                <div><b>{fmt(tip.day.steps)}</b> steps{tip.day.calories != null ? ` · ${fmt(tip.day.calories)} kcal` : ''}</div>
                {withMinimum && <div className={reachedMinimum(tip.day, minimum) ? 'ok' : 'miss'}>{reachedMinimum(tip.day, minimum) ? 'Daily minimum reached' : 'Daily minimum missed'}</div>}
                {tip.day.note && <div>{tip.day.note}</div>}
                <div style={{ opacity: 0.7 }}>{shortDevice(tip.day.device)}</div>
              </>
            ) : <div style={{ opacity: 0.7 }}>No data</div>}
          </div>
        )}
      </div>
      <div className="legend small muted">
        {withMinimum ? <>
          <span>Missed</span><i className="miss-3" /><i className="miss-2" /><i className="miss-1" />
          <span className="gap" />
          <span>Reached</span><i className="ok-1" /><i className="ok-2" /><i className="ok-3" />
        </> : <><span>Less</span><i className="ok-1" /><i className="ok-2" /><i className="ok-3" /><span>More</span></>}
        <span className="gap" />
        <i className="none" /><span>No data</span>
      </div>
    </section>
  );
}
