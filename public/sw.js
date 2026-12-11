// Service worker: Web Push handling + notification click routing.
// Constants below are the public anon credentials (safe to ship in a worker).

const SUPABASE_URL = "https://lfvzwjnccncslxibeurl.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imxmdnp3am5jY25jc2x4aWJldXJsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYxNDYwNzAsImV4cCI6MjExMTcyMjA3MH0.F76N-I6d-_aAgfdz44ZZY6EfyeHqVDdi7Un54NO-gjY";

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {
    title: 'Авджии МТ',
    body: '',
    url: '/',
    actions: false,
    eventId: null,
    weekendEventIds: null,
  };
  try {
    if (event.data) data = { ...data, ...event.data.json() };
  } catch {
    // Malformed payload: show the generic notification.
  }

  const isWeekend = data.actions === 'days';
  // Reminder for a single unanswered day shows "Идвам"; both days (or the
  // announcement) show "Идвам и двата дни".
  const dayCount = Array.isArray(data.weekendEventIds)
    ? data.weekendEventIds.length
    : data.eventId
      ? 1
      : 0;
  const options = {
    body: data.body,
    icon: '/icon-512.webp',
    badge: '/badge-96.png',
    tag: data.eventId ? `event-${data.eventId}` : 'avdzhii',
    renotify: true,
    requireInteraction: true,
    silent: false,
    vibrate: [300, 100, 300],
    data: { url: data.url, eventId: data.eventId, weekendEventIds: data.weekendEventIds },
    actions: isWeekend
      ? [
          { action: 'coming', title: dayCount > 1 ? 'Идвам и двата дни' : 'Идвам' },
          { action: 'not_coming', title: 'Не идвам' },
        ]
      : data.actions
        ? [
            { action: 'coming', title: 'Идвам' },
            { action: 'not_coming', title: 'Не идвам' },
          ]
        : [],
  };

  event.waitUntil(self.registration.showNotification(data.title, options));
});

self.addEventListener('notificationclick', (event) => {
  const action = event.action; // 'coming' | 'not_coming' | ''
  const data = event.notification.data || {};
  event.notification.close();

  const handle = async () => {
    if ((action === 'coming' || action === 'not_coming')) {
      // Weekend notifications carry weekendEventIds (answer BOTH days);
      // single-day notifications carry eventId only.
      const targets: string[] = Array.isArray(data.weekendEventIds) && data.weekendEventIds.length
        ? data.weekendEventIds
        : data.eventId
          ? [data.eventId]
          : [];
      if (targets.length === 0) return;
      const session = await getCachedSession();
      if (session) {
        await Promise.all(
          targets.map((id) =>
            fetch(`${SUPABASE_URL}/functions/v1/attendance`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${session.access_token}`,
                apikey: SUPABASE_ANON_KEY,
              },
              body: JSON.stringify({ event_id: id, response: action }),
            }).catch(() => {})
          )
        );
      }
    }
    // A tap (no action button) on a weekend notification opens the
    // weekend screen so the member can answer each day separately.
    let url = data.url || '/';
    if (!action && Array.isArray(data.weekendEventIds) && data.weekendEventIds.length) {
      url = `/?weekend=${data.weekendEventIds.join(',')}`;
    }
    // Focus or open the app at the target page.
    const clientList = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    });
    for (const client of clientList) {
      if ('focus' in client) {
        await client.focus();
        if (client.navigate) {
          await client.navigate(url);
        } else {
          client.postMessage({ type: 'open-url', url });
        }
        return;
      }
    }
    await self.clients.openWindow(url);
  };

  event.waitUntil(handle());
});

async function getCachedSession() {
  try {
    const cache = await caches.open('lk-session');
    const cached = await cache.match('session');
    if (!cached) return null;
    const session = await cached.json();
    if (!session || session.expires_at * 1000 < Date.now() + 30000) return null;
    return session;
  } catch {
    return null;
  }
}
