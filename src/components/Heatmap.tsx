import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { ActivityDay, DailyMinimum } from '../types/activity';
import { addDays, fmt, fmtDate, isoDate, MONTHS, shortDevice, WEEKDAYS, weekdayIndex } from '../lib/format';
import { average, reachedMinimum } from '../lib/stats';
import { daysWithMetric, type MetricInfo } from '../lib/metric';

interface HeatmapProps {
  days: ActivityDay[];
  minimum: DailyMinimum;
  metric: MetricInfo;
  years: string[];
  year: string;
  onYearChange: (year: string) => void;
}

interface Tip {
  day: ActivityDay | null;
  date: string;
  x: number;
  y: number;
}

const FALLBACK_MINIMUM = { steps: 6000, calories: 300 };

function levelClass(day: ActivityDay, minimum: DailyMinimum, metric: MetricInfo): string {
  const ratio = metric.value(day) / (metric.minimum(minimum) || metric.minimum(FALLBACK_MINIMUM));
  if (reachedMinimum(day, minimum)) return ratio < 1.25 ? 'ok-1' : ratio < 1.75 ? 'ok-2' : 'ok-3';
  return ratio >= 0.85 ? 'miss-1' : ratio >= 0.6 ? 'miss-2' : 'miss-3';
}

export function Heatmap({ days, minimum, metric, years, year, onYearChange }: HeatmapProps) {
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
  const yearDays = useMemo(() => days.filter((d) => d.date.startsWith(year)), [days, year]);
  const cell = Math.max(10, Math.min(20, Math.floor((width - 36) / 54) - 3));

  const weeks = useMemo(() => {
    const y = Number(year);
    const jan1 = new Date(y, 0, 1), dec31 = new Date(y, 11, 31);
    const result: { month: string; cells: { date: string; inYear: boolean }[] }[] = [];
    for (let cursor = addDays(jan1, -weekdayIndex(jan1)); cursor <= dec31; cursor = addDays(cursor, 7)) {
      const dates = Array.from({ length: 7 }, (_, i) => addDays(cursor, i));
      const firstOfMonth = dates.find((d) => d.getDate() === 1 && d.getFullYear() === y);
      result.push({ month: firstOfMonth ? MONTHS[firstOfMonth.getMonth()]! : '', cells: dates.map((d) => ({ date: isoDate(d), inYear: d.getFullYear() === y })) });
    }
    return result;
  }, [year]);

  const showTip = (event: MouseEvent<HTMLDivElement>) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-date]');
    if (!target || !wrap.current) { setTip(null); return; }
    const box = wrap.current.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    const date = target.dataset.date!;
    setTip({ day: byDate.get(date) ?? null, date, x: Math.min(Math.max(rect.left - box.left + rect.width / 2, 90), box.width - 90), y: rect.top - box.top });
  };

  const reachedCount = yearDays.filter((d) => reachedMinimum(d, minimum)).length;

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Calendar</h2>
        <div className="row">
          <span className="muted small">{yearDays.length ? `${fmt(yearDays.length)} days · average ${fmt(average(daysWithMetric(yearDays, metric.key).map((d) => metric.value(d))))} ${metric.unit} · minimum reached on ${fmt(reachedCount)} days, missed on ${fmt(yearDays.length - reachedCount)}` : 'no data for this year'}</span>
          <select value={year} onChange={(e) => onYearChange(e.target.value)} aria-label="Year">{years.map((y) => <option key={y} value={y}>{y}</option>)}</select>
        </div>
      </div>
      <div ref={wrap} className="heat-wrap" onMouseLeave={() => setTip(null)}>
        <div className="heat-scroll" onScroll={() => setTip(null)}>
        <div className="heatmap" style={{ gridTemplateRows: `16px repeat(7, ${cell}px)`, gridAutoColumns: `${cell}px` }} onMouseOver={showTip} onClick={showTip}>
          <div className="m" />
          {WEEKDAYS.map((w, i) => <div key={w} className="w" style={{ lineHeight: `${cell}px` }}>{i % 2 === 0 ? w : ''}</div>)}
          {weeks.map((week, wi) => [
            <div key={`m${wi}`} className="m">{week.month}</div>,
            ...week.cells.map(({ date, inYear }) => {
              if (!inYear) return <div key={date} className="d out" />;
              const day = byDate.get(date);
              return <div key={date} data-date={date} className={`d ${day && (metric.key === 'steps' || day.calories != null) ? levelClass(day, minimum, metric) : 'none'} ${tip?.date === date ? 'active' : ''}`} />;
            }),
          ])}
        </div>
        </div>
        {tip && (
          <div className="heat-tip" style={{ left: tip.x, top: tip.y }} role="tooltip">
            <div>{fmtDate(tip.date)}</div>
            {tip.day ? (
              <>
                <div><b>{fmt(tip.day.steps)}</b> steps{tip.day.calories != null ? ` · ${fmt(tip.day.calories)} kcal` : ''}</div>
                <div className={reachedMinimum(tip.day, minimum) ? 'ok' : 'miss'}>{reachedMinimum(tip.day, minimum) ? 'Daily minimum reached' : 'Daily minimum missed'}</div>
                {tip.day.note && <div>{tip.day.note}</div>}
                <div style={{ opacity: 0.7 }}>{shortDevice(tip.day.device)}</div>
              </>
            ) : <div style={{ opacity: 0.7 }}>No data</div>}
          </div>
        )}
      </div>
      <div className="legend small muted">
        <span>Missed</span><i className="miss-3" /><i className="miss-2" /><i className="miss-1" />
        <span className="gap" />
        <span>Reached</span><i className="ok-1" /><i className="ok-2" /><i className="ok-3" />
        <span className="gap" />
        <i className="none" /><span>No data</span>
      </div>
    </section>
  );
}
