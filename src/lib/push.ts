import { supabase } from './supabase';

// The public VAPID key — same value the server signs with.
const VAPID_PUBLIC_KEY =
  'BO0eH41JO07-enrSZyUo3wZpFqItrCmeRkS-kTS83WwmTSHw6KhDIijEzWRNMi8N3B50EGmhnwdrbtbS6SLFeMg';

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const base64padded = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64padded);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export type PushSupport =
  | 'supported'
  | 'no-secure-context'
  | 'no-service-worker'
  | 'no-push-manager'
  | 'ios-not-installed';

export function pushSupport(): PushSupport {
  if (typeof window === 'undefined') return 'no-service-worker';
  if (!window.isSecureContext) return 'no-secure-context';
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    // iOS Safari exposes navigator.standalone only on the installed app.
    ('standalone' in window.navigator && (window.navigator as { standalone?: boolean }).standalone === true);
  const isIOS = /iPad|iPhone|iPod/.test(window.navigator.userAgent);
  if (isIOS && !standalone) return 'ios-not-installed';
  if (!('serviceWorker' in window.navigator)) return 'no-service-worker';
  if (!('PushManager' in window)) return 'no-push-manager';
  return 'supported';
}

async function cacheSessionForWorker(): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  const cache = await caches.open('lk-session');
  if (session) {
    await cache.put(
      'session',
      new Response(JSON.stringify(session), {
        headers: { 'Content-Type': 'application/json' },
      })
    );
  } else {
    await cache.delete('session');
  }
}

async function registerServiceWorker(): Promise<ServiceWorkerRegistration> {
  const reg = await window.navigator.serviceWorker.register('/sw.js');
  await window.navigator.serviceWorker.ready;
  await cacheSessionForWorker();
  return reg;
}

export async function getExistingSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== 'supported') return null;
  const reg = await window.navigator.serviceWorker.getRegistration();
  if (!reg) return null;
  return (await reg.pushManager.getSubscription()) ?? null;
}

/** Returns true if notifications are currently granted. */
export function notificationsGranted(): boolean {
  return typeof Notification !== 'undefined' && Notification.permission === 'granted';
}

export async function enableNotifications(): Promise<{
  ok: boolean;
  error?: string;
  errorDetail?: string;
}> {
  const support = pushSupport();
  if (support === 'ios-not-installed') {
    return {
      ok: false,
      error:
        'На iPhone първо инсталирайте приложението: в Safari докоснете бутона „Сподели“ и изберете „Добавяне към Начален екран“, след което включете известията от приложението.',
    };
  }
  if (support !== 'supported') {
    return {
      ok: false,
      error: 'Устройството или браузърът не поддържа известия.',
    };
  }
  try {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      return { ok: false, error: 'Разрешението за известия е отказано.' };
    }
    const reg = await registerServiceWorker();
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
      }));
    const json = sub.toJSON();
    const keys = json.keys as { p256dh: string; auth: string };
    const { error } = await supabase.from('push_subscriptions').upsert(
      {
        endpoint: sub.endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
      },
      { onConflict: 'endpoint' }
    );
    if (error) return { ok: false, error: 'Не успя да се запише абонаментът.' };
    return { ok: true };
  } catch (err) {
    console.error('enableNotifications failed:', err);
    const detail =
      err instanceof Error
        ? `${err.name}: ${err.message}`
        : String(err);
    return {
      ok: false,
      error: 'Възникна грешка при включване на известията.',
      errorDetail: detail,
    };
  }
}

export async function disableNotifications(): Promise<{ ok: boolean; error?: string }> {
  try {
    const reg = await window.navigator.serviceWorker.getRegistration();
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub) await sub.unsubscribe();
    const { error } = await supabase
      .from('push_subscriptions')
      .delete()
      .eq('endpoint', sub?.endpoint ?? '');
    // Even if the row is gone or the unsubscribe failed, treat as success
    // only when the browser subscription is really gone.
    const still = reg ? await reg.pushManager.getSubscription() : null;
    if (still) return { ok: false, error: 'Не успя да се изключи. Опитайте отново.' };
    if (error) return { ok: false, error: 'Не успя да се изключи на сървъра.' };
    return { ok: true };
  } catch {
    return { ok: false, error: 'Възникна грешка при изключване.' };
  }
}

// Keep the cached session fresh so notification action buttons can answer
// even when the app is closed.
supabase.auth.onAuthStateChange(() => {
  cacheSessionForWorker();
});
