import { createClient } from 'npm:@supabase/supabase-js@2';
import { webpush, dayLabel } from '../_shared/webpush.ts';
import { targetWeekend } from '../_shared/weekend.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

interface DbEvent {
  id: string;
  type: string;
  event_date: string;
  start_time: string;
  meeting_point: string;
  group_id: string;
  hunting_grounds?: { name: string } | null;
}

interface GroupRow {
  id: string;
  name: string;
  announcement_weekday: number | null;
  announcement_time: string;
  reminder_weekday: number | null;
  reminder_time: string;
  last_announcement_for: string | null;
  last_reminder_for: string | null;
}

interface ProfileRow {
  id: string;
  group_id: string;
  is_app_owner?: boolean;
}

interface PushBody {
  title: string;
  body: string;
  url: string;
  // 'days' = weekend actions ("Идвам и двата дни" / "Не идвам"),
  // 'coming' = single-day actions ("Идвам" / "Не идвам").
  actions: 'days' | 'coming' | false;
  eventId?: string;
  groupId?: string;
  weekendEventIds?: string[] | null;
}

interface LogRow {
  user_id: string | null;
  group_id: string | null;
  type: 'weekend' | 'reminder' | 'single' | 'extra' | 'test';
  event_id: string | null;
  status: 'sent' | 'failed';
  error: string | null;
  endpoint: string;
}

// Secrets live in the database vault. The private-schema RPC is NOT
// reachable through PostgREST (it only exposes `public`), so the lookup
// goes through a public-schema wrapper that itself checks the caller is
// the service role — identical security, reachable endpoint.
const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

async function getSecret(name: string): Promise<string> {
  const { data, error } = await admin.rpc('get_push_secret_public', {
    p_name: name,
  });
  if (error) {
    console.error(`get_push_secret_public(${name}) failed:`, error.message);
    throw new Error(`Missing secret: ${name} (${error.message})`);
  }
  if (!data) throw new Error(`Missing secret: ${name} (empty)`);
  return data as string;
}

/** Sofia local date "YYYY-MM-DD" right now. */
function sofiaDate(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' }).format(
    new Date()
  );
}

/** Sofia local "HH:MM" right now (schedules compare minutes too). */
function sofiaHM(): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Sofia',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date());
}

/** Sofia weekday number (0=Sun..6=Sat) right now. */
function sofiaWeekday(): number {
  const d = sofiaDate();
  return new Date(`${d}T00:00:00Z`).getUTCDay();
}

function bgDowShort(weekday: number): string {
  return ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'][weekday];
}

/** "12–13.12" style range from a targetWeekend result. */
function weekendRange(dates: string[]): string {
  const dm = (iso: string) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}`;
  if (dates.length === 1) return dm(dates[0]);
  return `${dm(dates[0])}–${dm(dates[1])}`;
}

/** ISO date shifted by n days. */
function isoShift(isoDate: string, n: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Sofia "HH:MM" today -> UTC ISO timestamp. */
function sofiaLocalToUtc(sofiaToday: string, hm: string): string {
  const utc = new Date(`${sofiaToday}T${hm}:00+03:00`);
  return utc.toISOString();
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders });
  }
  try {
    const { mode = 'single', eventId, groupId, kind = 'weekend', recipients = 'self', saturday, sendAt }:
      {
        mode?: Mode;
        eventId?: string;
        groupId?: string;
        kind?: 'weekend' | 'reminder';
        recipients?: 'self' | 'group';
        saturday?: string;
        sendAt?: string;
      } =
      await req.json();

    // Identify the caller: cron (shared vault secret), a signed-in user,
    // or nobody (rejected).
    let callerUid: string | null = null;
    let prof: { role: string; is_association_admin: boolean; is_demo: boolean; is_app_owner: boolean; group_id: string } | null = null;
    const cronSecret = req.headers.get('x-cron-secret');
    const isCron = !!cronSecret && cronSecret === (await getSecret('CRON_SECRET'));
    if (!isCron) {
      const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
      if (token) {
        const { data } = await admin.auth.getUser(token);
        callerUid = data?.user?.id ?? null;
        if (callerUid) {
          const { data: p } = await admin
            .from('profiles')
            .select('role, is_association_admin, is_demo, is_app_owner, group_id')
            .eq('id', callerUid)
            .maybeSingle();
          prof = (p ?? null) as typeof prof;
        }
      }
    }
    const isAdminUser = !!prof && !prof.is_demo && (prof.role === 'admin' || prof.is_association_admin);
    const isOwnerUser = !!prof && !!prof.is_app_owner && !prof.is_demo;
    if (!isCron && !isAdminUser && !(mode === 'test' && isOwnerUser)) {
      return new Response(JSON.stringify({ error: 'Само администратор.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // ---- mode 'single': manual push for one event (behaviour unchanged).
    if (mode === 'single') {
      const { data } = await admin
        .from('events')
        .select('*, hunting_grounds(name)')
        .eq('id', eventId!);
      const summary = await sendForEvents((data ?? []) as DbEvent[], 'single');
      return new Response(JSON.stringify(summary), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // ---- mode 'extra': extra hunt days 2 days ahead at 08:00 (unchanged).
    if (mode === 'extra') {
      const sofia = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia' });
      const nowD = new Date();
      const plus2 = new Date(nowD);
      plus2.setUTCDate(plus2.getUTCDate() + 2);
      const target = sofia.format(plus2); // YYYY-MM-DD
      const { data } = await admin
        .from('events')
        .select('*, hunting_grounds(name)')
        .eq('event_date', target)
        .eq('source', 'extra');
      const summary = await sendForEvents((data ?? []) as DbEvent[], 'extra');
      return new Response(JSON.stringify(summary), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // ---- mode 'weekend-now': real weekend announcement for one group,
    // right now (group admin of THAT group or association admin).
    if (mode === 'weekend-now') {
      if (!groupId) {
        return new Response(JSON.stringify({ error: 'Липсва група.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const allowed =
        isCron ||
        (!!prof &&
          !prof.is_demo &&
          (prof.is_association_admin ||
            (prof.role === 'admin' && prof.group_id === groupId)));
      if (!allowed) {
        return new Response(JSON.stringify({ error: 'Само администратор на групата.' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const dates = targetWeekend(sofiaDate());
      const { data: evs } = await admin
        .from('events')
        .select('*, hunting_grounds(name)')
        .in('event_date', dates)
        .eq('group_id', groupId)
        .order('event_date')
        .order('start_time');
      const real = ((evs ?? []) as DbEvent[]).filter((ev) => ev.source !== 'demo');
      const summary = await sendWeekendAnnouncements(real, dates);
      return new Response(JSON.stringify(summary), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // ---- mode 'test': app owner runs the REAL send code path as a
    // rehearsal — same payload, same recipients logic, logged as 'test',
    // never touches last_announcement_for / last_reminder_for.
    // recipients 'self' -> only the owner's subscriptions; 'group' ->
    // every member of the group (real pushes, confirmed in the UI).
    // sendAt 'HH:MM' schedules it for today (Sofia) via test_pushes.
    if (mode === 'test') {
      if (!prof || !prof.is_app_owner) {
        return new Response(JSON.stringify({ error: 'Само собственикът на приложението.' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const gid = groupId || prof.group_id;
      if (!gid) {
        return new Response(JSON.stringify({ error: 'Липсва група.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      if (!saturday) {
        return new Response(JSON.stringify({ error: 'Липсва дата на събота.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      if (sendAt) {
        const sendAtIso = sofiaLocalToUtc(sofiaDate(), sendAt);
        const { error: insErr } = await admin.from('test_pushes').insert({
          owner_id: callerUid!,
          kind,
          recipients,
          group_id: gid,
          saturday,
          send_at: sendAtIso,
        });
        if (insErr) {
          return new Response(JSON.stringify({ error: insErr.message }), {
            status: 500,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ scheduled: true }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const summary = await sendTestRun(gid, kind, recipients, [saturday, isoShift(saturday, 1)], callerUid!);
      return new Response(JSON.stringify(summary), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // ---- mode 'tick': the hourly cron. Per group, per schedule,
    // compared by Sofia weekday and HOUR only (minutes ignored), tracked
    // by the Saturday of the target weekend so nothing sends twice.
    if (mode === 'tick') {
      const today = sofiaDate();
      const dow = sofiaWeekday();
      const hm = sofiaHM(); // "HH:MM" — minutes matter now
      const dates = targetWeekend(today);
      const saturday = dates[0];

      const { data: groups } = await admin
        .from('groups')
        .select(
          'id, name, announcement_weekday, announcement_time, reminder_weekday, reminder_time, last_announcement_for, last_reminder_for'
        )
        .eq('is_demo', false);
      const groupRows = (groups ?? []) as GroupRow[];

      const { data: allEvents } = await admin
        .from('events')
        .select('*, hunting_grounds(name)')
        .in('event_date', dates)
        .order('event_date')
        .order('start_time');
      const events = ((allEvents ?? []) as DbEvent[]).filter((ev) => ev.source !== 'demo');

      let totalSent = 0;
      let totalRemoved = 0;

      for (const g of groupRows) {
        const groupEvents = events.filter((e) => e.group_id === g.id);

        // Announcement: weekday matches, HH:MM reached, not sent this weekend.
        if (
          g.announcement_weekday !== null &&
          g.announcement_weekday === dow &&
          hm >= String(g.announcement_time).slice(0, 5) &&
          g.last_announcement_for !== saturday &&
          groupEvents.length > 0
        ) {
          const res = await sendWeekendAnnouncements(groupEvents, dates);
          totalSent += res.sent;
          totalRemoved += res.removed;
          if (res.sent > 0) {
            await admin
              .from('groups')
              .update({ last_announcement_for: saturday })
              .eq('id', g.id);
          }
        }

        // Reminder: same rules with reminder schedule; per-member days.
        if (
          g.reminder_weekday !== null &&
          g.reminder_weekday === dow &&
          hm >= String(g.reminder_time).slice(0, 5) &&
          g.last_reminder_for !== saturday &&
          groupEvents.length > 0
        ) {
          const res = await sendReminders(groupEvents);
          totalSent += res.sent;
          totalRemoved += res.removed;
          if (res.sent > 0) {
            await admin
              .from('groups')
              .update({ last_reminder_for: saturday })
              .eq('id', g.id);
          }
        }
      }
      // Scheduled test pushes due now (created from the owner panel).
      const { data: dueTests } = await admin
        .from('test_pushes')
        .select('id, owner_id, kind, recipients, group_id, saturday')
        .is('sent_at', null)
        .lte('send_at', new Date().toISOString());
      for (const t of (dueTests ?? []) as {
        id: string;
        owner_id: string;
        kind: 'weekend' | 'reminder';
        recipients: 'self' | 'group';
        group_id: string;
        saturday: string;
      }[]) {
        const res = await sendTestRun(
          t.group_id,
          t.kind,
          t.recipients,
          [t.saturday, isoShift(t.saturday, 1)],
          t.owner_id
        );
        totalSent += res.sent;
        totalRemoved += res.removed;
        await admin
          .from('test_pushes')
          .update({ sent_at: new Date().toISOString() })
          .eq('id', t.id);
      }

      return new Response(JSON.stringify({ sent: totalSent, removed: totalRemoved }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: 'Непознат режим.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: (err as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});

/** Weather line per date from Open-Meteo daily (optional — never blocks). */
async function weatherByDateMap(dates: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  try {
    const url =
      'https://api.open-meteo.com/v1/forecast?latitude=42.0&longitude=27.53' +
      '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
      '&timezone=Europe%2FSofia&forecast_days=16';
    const res = await fetch(url);
    if (res.ok) {
      const json = await res.json();
      for (let i = 0; i < json.daily.time.length; i++) {
        const date = json.daily.time[i];
        if (!dates.includes(date)) continue;
        const min = Math.round(json.daily.temperature_2m_min[i]);
        const max = Math.round(json.daily.temperature_2m_max[i]);
        const rain = json.daily.precipitation_probability_max[i] ?? 0;
        map.set(date, ` Време: ${min}–${max}°, дъжд ${rain}%.`);
      }
    }
  } catch {
    // Weather is optional — notifications go out without it.
  }
  return map;
}

async function writeLog(rows: LogRow[]): Promise<void> {
  if (rows.length === 0) return;
  const { error } = await admin.from('notification_log').insert(rows);
  if (error) console.error('notification_log insert failed:', error.message);
}

/**
 * Weekend announcement payload for one group's events:
 * "Уикенд 12–13.12: Сб – Саботиново, Нд – Крантевци, сбор 07:30 при Новата къща".
 */
function weekendPayload(dayEvents: DbEvent[], dates: string[]): PushBody {
  const grounds = dayEvents
    .map((e, i) => `${i === 0 ? 'Сб' : 'Нд'} – ${e.hunting_grounds?.name ?? 'без мерия'}`)
    .join(', ');
  const first = dayEvents[0];
  const body =
    `Уикенд ${weekendRange(dates)}: ${grounds}, сбор ${String(first.start_time).slice(0, 5)} при ${first.meeting_point}.`;
  return {
    title: 'Уикенд – предстоящи ловове',
    body,
    url: `/?weekend=${dayEvents.map((e) => e.id).join(',')}`,
    actions: 'days',
    // Action buttons need the first event; the screen needs all ids.
    eventId: first.id,
    weekendEventIds: dayEvents.map((e) => e.id),
  };
}

/**
 * ONE weekend notification per group covering both days.
 * Goes to ALL members of the group, answered or not.
 */
async function sendWeekendAnnouncements(
  events: DbEvent[],
  dates: string[]
): Promise<{ sent: number; removed: number }> {
  if (events.length === 0) return { sent: 0, removed: 0 };
  const { data: profiles } = await admin.from('profiles').select('id, group_id');

  type Job = { userId: string; groupId: string; payload: PushBody };
  const jobs: Job[] = [];
  const groupIds = [...new Set(events.map((e) => e.group_id))];
  for (const gid of groupIds) {
    const dayEvents = events
      .filter((e) => e.group_id === gid)
      .sort((a, b) => a.event_date.localeCompare(b.event_date));
    if (dayEvents.length === 0) continue;
    const payload = weekendPayload(dayEvents, dates);
    for (const p of (profiles ?? []).filter((p) => p.group_id === gid)) {
      jobs.push({ userId: p.id, groupId: gid, payload });
    }
  }
  return deliver(jobs, 'weekend');
}

/**
 * Test run from the owner panel or the scheduled test_pushes table.
 * EXACTLY the same code path and payload as the real scheduled send —
 * same title, text, buttons, weather, deep link. Logged as 'test' and
 * never touches last_announcement_for / last_reminder_for.
 * Returns sent/skipped counts for the panel summary.
 */
async function sendTestRun(
  groupId: string,
  kind: 'weekend' | 'reminder',
  recipients: 'self' | 'group',
  dates: string[],
  callerUid: string
): Promise<{ sent: number; removed: number; skipped: number }> {
  const { data: evs } = await admin
    .from('events')
    .select('*, hunting_grounds(name)')
    .in('event_date', dates)
    .eq('group_id', groupId)
    .order('event_date')
    .order('start_time');
  const events = ((evs ?? []) as DbEvent[]).filter((ev) => ev.source !== 'demo');
  if (events.length === 0) return { sent: 0, removed: 0, skipped: 0 };

  if (kind === 'weekend') {
    const payload = weekendPayload(events, dates);
    let jobs: { userId: string; groupId: string; payload: PushBody }[];
    if (recipients === 'self') {
      jobs = [{ userId: callerUid, groupId, payload }];
    } else {
      const { data: profiles } = await admin
        .from('profiles')
        .select('id, group_id')
        .eq('group_id', groupId);
      jobs = (profiles ?? []).map((p) => ({
        userId: p.id,
        groupId,
        payload,
      }));
    }
    const res = await deliver(jobs, 'test');
    return { ...res, skipped: 0 };
  }

  // Reminder test: per recipient, only THEIR unanswered days — the same
  // logic as the real Friday send.
  const { data: profiles } = await admin
    .from('profiles')
    .select('id, group_id')
    .eq('group_id', groupId);
  const eventIds = events.map((e) => e.id);
  const { data: responses } = await admin
    .from('event_responses')
    .select('event_id, user_id')
    .in('event_id', eventIds);
  const answered = new Set(
    (responses ?? []).map((r) => `${r.event_id}:${r.user_id}`)
  );

  type Job = { userId: string; groupId: string; payload: PushBody };
  const jobs: Job[] = [];
  let skipped = 0;
  for (const p of profiles ?? []) {
    if (recipients === 'self' && p.id !== callerUid) continue;
    const mine = events.filter(
      (ev) => ev.group_id === p.group_id && !answered.has(`${ev.id}:${p.id}`)
    );
    if (mine.length === 0) {
      skipped++; // answered both days — nothing to remind
      continue;
    }
    const listing = mine
      .map(
        (ev) =>
          `${bgDowShort(new Date(`${ev.event_date}T00:00:00Z`).getUTCDay())} ${Number(ev.event_date.slice(8, 10))}.${Number(ev.event_date.slice(5, 7))} – ${ev.hunting_grounds?.name ?? 'без мерия'}`
      )
      .join(', ');
    jobs.push({
      userId: p.id,
      groupId,
      payload: {
        title: 'Напомняне',
        body: `${listing}. Още не си отговорил.`,
        url: `/?weekend=${mine.map((e) => e.id).join(',')}`,
        actions: 'days',
        eventId: mine[0].id,
        weekendEventIds: mine.map((e) => e.id),
      },
    });
  }
  const res = await deliver(jobs, 'test');
  return { ...res, skipped };
}

/**
 * Friday reminder: ONE notification per member, listing only the days
 * that member has not answered. Members who answered every listed day
 * get nothing.
 */
async function sendReminders(
  events: DbEvent[]
): Promise<{ sent: number; removed: number }> {
  if (events.length === 0) return { sent: 0, removed: 0 };
  const eventIds = events.map((e) => e.id);
  const [{ data: profiles }, { data: responses }] = await Promise.all([
    admin.from('profiles').select('id, group_id'),
    admin
      .from('event_responses')
      .select('event_id, user_id')
      .in('event_id', eventIds),
  ]);
  const answered = new Set(
    (responses ?? []).map((r) => `${r.event_id}:${r.user_id}`)
  );

  type Job = { userId: string; groupId: string; payload: PushBody };
  const jobs: Job[] = [];
  for (const p of profiles ?? []) {
    const mine = events.filter(
      (ev) => ev.group_id === p.group_id && !answered.has(`${ev.id}:${p.id}`)
    );
    if (mine.length === 0) continue; // answered everything — no reminder
    const listing = mine
      .map(
        (ev) =>
          `${bgDowShort(new Date(`${ev.event_date}T00:00:00Z`).getUTCDay())} ${Number(ev.event_date.slice(8, 10))}.${Number(ev.event_date.slice(5, 7))} – ${ev.hunting_grounds?.name ?? 'без мерия'}`
      )
      .join(', ');
    jobs.push({
      userId: p.id,
      groupId: p.group_id,
      payload: {
        title: 'Напомняне',
        body: `${listing}. Още не си отговорил.`,
        url: `/?weekend=${mine.map((e) => e.id).join(',')}`,
        actions: 'days',
        eventId: mine[0].id,
        weekendEventIds: mine.map((e) => e.id),
      },
    });
  }
  return deliver(jobs, 'reminder');
}

/** Manual single/extra push per (event, user) — behaviour unchanged. */
async function sendForEvents(
  events: DbEvent[],
  type: 'single' | 'extra'
): Promise<{ sent: number; removed: number }> {
  const real = events.filter((ev) => ev.source !== 'demo');
  if (real.length === 0) return { sent: 0, removed: 0 };
  const weather = await weatherByDateMap([...new Set(real.map((e) => e.event_date))]);
  const { data: profiles } = await admin.from('profiles').select('id, group_id');

  type Job = { userId: string; groupId: string; payload: PushBody };
  const jobs: Job[] = [];
  for (const ev of real) {
    const groupMembers = (profiles ?? []).filter((p) => p.group_id === ev.group_id);
    const ground = ev.hunting_grounds?.name;
    const time = String(ev.start_time).slice(0, 5);
    const where = ground ? ` – мерия ${ground}` : '';
    const base = `${dayLabel(ev.event_date)}: ${ev.type}${where}, сбор ${time} при ${ev.meeting_point}` +
      (weather.get(ev.event_date) ?? '');
    const url = `/?event=${ev.id}`;
    for (const p of groupMembers) {
      jobs.push({
        userId: p.id,
        groupId: ev.group_id,
        payload: {
          title:
            ev.type.charAt(0).toUpperCase() + ev.type.slice(1) +
            (ground ? ` – ${ground}` : ''),
          body: base + '. Идваш ли?',
          url,
          actions: 'coming',
          eventId: ev.id,
        },
      });
    }
  }
  return deliver(jobs, type);
}

/** Send every job's push, log each outcome, drop dead subscriptions. */
async function deliver(
  jobs: { userId: string; groupId: string; payload: PushBody }[],
  type: 'weekend' | 'reminder' | 'single' | 'extra' | 'test'
): Promise<{ sent: number; removed: number }> {
  if (jobs.length === 0) return { sent: 0, removed: 0 };
  const userIds = [...new Set(jobs.map((j) => j.userId))];
  const { data: subs } = await admin
    .from('push_subscriptions')
    .select('*')
    .in('user_id', userIds);

  const vapidPublicKey = await getSecret('VAPID_PUBLIC_KEY');
  const vapidPrivateKey = await getSecret('VAPID_PRIVATE_KEY');

  const logRows: LogRow[] = [];
  const removeIds: string[] = [];
  let sent = 0;

  for (const sub of subs ?? []) {
    for (const job of jobs.filter((j) => j.userId === sub.user_id)) {
      const logBase = {
        user_id: sub.user_id,
        group_id: job.groupId,
        type,
        event_id: job.payload.eventId ?? null,
        endpoint: sub.endpoint,
      };
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          JSON.stringify(job.payload),
          {
            vapidDetails: {
              subject: 'mailto:admin@lovenklub.bg',
              publicKey: vapidPublicKey,
              privateKey: vapidPrivateKey,
            },
            TTL: 24 * 3600,
            headers: { Urgency: 'high' },
          }
        );
        sent++;
        logRows.push({ ...logBase, status: 'sent', error: null });
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        console.error(`Push send failed (${status}):`, (err as Error).message);
        logRows.push({
          ...logBase,
          status: 'failed',
          error: `${status ?? ''} ${(err as Error).message}`.trim(),
        });
        if (status === 404 || status === 410) removeIds.push(sub.id);
      }
    }
  }

  if (removeIds.length) {
    await admin.from('push_subscriptions').delete().in('id', removeIds);
  }
  await writeLog(logRows);
  return { sent, removed: removeIds.length };
}

type Mode = 'tick' | 'weekend-now' | 'test' | 'single' | 'extra';
