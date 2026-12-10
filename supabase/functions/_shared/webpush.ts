import webpush from 'https://esm.sh/web-push@3.6.7';

/** Returns {sat, sun} ISO dates for the coming Sat/Sun in Europe/Sofia. */
export function comingWeekend(): { sat: string; sun: string } {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Sofia',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = fmt.formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  const today = new Date(`${get('year')}-${get('month')}-${get('day')}T00:00:00Z`);
  const daysToSat = (6 - today.getUTCDay() + 7) % 7;
  const sat = new Date(today);
  sat.setUTCDate(sat.getUTCDate() + daysToSat);
  const sun = new Date(sat);
  sun.setUTCDate(sun.getUTCDate() + 1);
  return { sat: sat.toISOString().slice(0, 10), sun: sun.toISOString().slice(0, 10) };
}

/** "Днес" / "Утре" / Bulgarian weekday name for an ISO date, in Sofia time. */
export function dayLabel(dateStr: string): string {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' });
  const today = fmt.format(new Date());
  const now = new Date();
  const tomorrow = new Date(now);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  if (dateStr === today) return 'Днес';
  if (dateStr === fmt.format(tomorrow)) return 'Утре';
  return new Date(`${dateStr}T12:00:00Z`).toLocaleDateString('bg-BG', {
    weekday: 'long',
    timeZone: 'UTC',
  });
}

export { webpush };
