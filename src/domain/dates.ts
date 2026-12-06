/**
 * Pure IST date utilities working strictly on YYYY-MM-DD local date strings.
 * Avoids timezone drift from Date.toISOString() in UTC.
 */

export function todayIST(now: Date = new Date()): string {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(now);
}

export function parseYMD(ymd: string): { year: number; month: number; day: number } {
  const [y, m, d] = ymd.split('-').map(Number);
  return { year: y, month: m, day: d };
}

export function formatYMD(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function clampDayInMonth(year: number, month: number, targetDay: number): string {
  const maxDay = daysInMonth(year, month);
  return formatYMD(year, month, Math.min(Math.max(1, targetDay), maxDay));
}

export function addDaysYMD(ymd: string, deltaDays: number): string {
  const { year, month, day } = parseYMD(ymd);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return formatYMD(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function addMonthsClampedYMD(ymd: string, deltaMonths: number, anchorDay?: number): string {
  const { year, month, day } = parseYMD(ymd);
  const totalMonths = year * 12 + (month - 1) + deltaMonths;
  const newYear = Math.floor(totalMonths / 12);
  const newMonth = (totalMonths % 12 + 12) % 12 + 1;
  return clampDayInMonth(newYear, newMonth, anchorDay ?? day);
}

export function diffDaysYMD(fromYMD: string, toYMD: string): number {
  const a = parseYMD(fromYMD);
  const b = parseYMD(toYMD);
  const msA = Date.UTC(a.year, a.month - 1, a.day);
  const msB = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((msB - msA) / 86400000);
}

export function endOfMonthYMD(ymd: string): string {
  const { year, month } = parseYMD(ymd);
  return formatYMD(year, month, daysInMonth(year, month));
}

export function startOfMonthYMD(ymd: string): string {
  const { year, month } = parseYMD(ymd);
  return formatYMD(year, month, 1);
}

export function formatDisplayDate(ymd: string, referenceToday?: string): string {
  const today = referenceToday ?? todayIST();
  if (ymd === today) return 'Today';
  if (ymd === addDaysYMD(today, -1)) return 'Yesterday';
  if (ymd === addDaysYMD(today, 1)) return 'Tomorrow';
  const { year, month, day } = parseYMD(ymd);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: year === parseYMD(today).year ? undefined : 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function formatMonthLabel(monthYMD: string): string {
  const { year, month } = parseYMD(monthYMD);
  const dt = new Date(Date.UTC(year, month - 1, 1));
  return new Intl.DateTimeFormat('en-IN', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}
