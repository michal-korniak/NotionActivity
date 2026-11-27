export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const DAY_MS = 86_400_000;

// Notion dates are calendar days; parsing them as local midnight keeps them on the right day in every time zone.
export function parseDate(s: string): Date {
  const [y = 1970, m = 1, d = 1] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const weekdayIndex = (d: Date) => (d.getDay() + 6) % 7;
export const daysBetween = (a: string, b: string) => Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / DAY_MS);

export const fmt = (n: number | null | undefined) => n == null || Number.isNaN(n) ? '—' : Math.round(n).toLocaleString('en-US');
export const fmtK = (n: number | null | undefined) => n == null || Number.isNaN(n) ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}k` : fmt(n);
export const fmtPct = (n: number) => Number.isNaN(n) ? '—' : `${(n * 100).toFixed(0)}%`;
export const fmtDate = (s: string) => parseDate(s).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
export const monthName = (key: string) => { const [y, m] = key.split('-'); return m ? `${MONTHS[Number(m) - 1]} ${y}` : key; };
export const shortDevice = (device: string | null) => (device ?? 'Unknown').replace(/^Huawei /, '');
