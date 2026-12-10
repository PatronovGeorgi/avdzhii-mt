const MONTHS_BG = [
  'Януари',
  'Февруари',
  'Март',
  'Април',
  'Май',
  'Юни',
  'Юли',
  'Август',
  'Септември',
  'Октомври',
  'Ноември',
  'Декември',
];

const DAYS_BG_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];

export function monthName(monthIndex: number): string {
  return MONTHS_BG[monthIndex];
}

export function dayHeaders(): string[] {
  return DAYS_BG_SHORT;
}

export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDateBG(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  return `${d} ${MONTHS_BG[m - 1].toLowerCase()} ${y} г.`;
}

export function formatTimeBG(time: string): string {
  return time.slice(0, 5);
}

/** Monday-first weekday index (0=Mon .. 6=Sun) */
export function mondayIndex(d: Date): number {
  return (d.getDay() + 6) % 7;
}

/** Grid of 42 cells (6 weeks) for a month view, Monday-first. */
export function monthGrid(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1 - mondayIndex(first));
  const cells: Date[] = [];
  for (let i = 0; i < 42; i++) {
    cells.push(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  }
  return cells;
}

export function eventTypeStyle(type: string): { bg: string; text: string; dot: string } {
  switch (type) {
    case 'хранене':
      return { bg: 'bg-moss-500/10', text: 'text-moss-600', dot: 'bg-moss-500' };
    case 'лов':
      return { bg: 'bg-amber-500/10', text: 'text-amber-dark', dot: 'bg-amber' };
    default:
      return { bg: 'bg-stone-500/10', text: 'text-stone-600', dot: 'bg-stone-500' };
  }
}
