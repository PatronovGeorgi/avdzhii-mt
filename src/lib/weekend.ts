/**
 * Target weekend for push scheduling.
 * Keep in sync with supabase/functions/_shared/weekend.ts.
 *
 * Rules (Europe/Sofia local date as YYYY-MM-DD):
 * - Mon–Fri -> the next Saturday and its Sunday.
 * - Saturday -> that Saturday and that Sunday.
 * - Sunday -> that Sunday only.
 */
export function targetWeekend(sofiaDate: string): string[] {
  const [y, m, d] = sofiaDate.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat

  if (day === 6) {
    const sun = new Date(Date.UTC(y, m - 1, d + 1));
    return [sofiaDate, iso(sun)];
  }
  if (day === 0) {
    return [sofiaDate];
  }
  const sat = new Date(Date.UTC(y, m - 1, d + (6 - day)));
  const sun = new Date(Date.UTC(y, m - 1, d + (7 - day)));
  return [iso(sat), iso(sun)];
}

function iso(d: Date): string {
  return d.toISOString().slice(0, 10);
}
