import webpush from 'https://esm.sh/web-push@3.6.7';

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
