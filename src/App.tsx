import { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import BottomNav, { type Tab } from '@/components/BottomNav';
import NamePrompt from '@/components/NamePrompt';
import AuthScreen from '@/screens/AuthScreen';
import JoinGroupScreen from '@/screens/JoinGroupScreen';
import DistributionScreen from '@/screens/DistributionScreen';
import CalendarScreen from '@/screens/CalendarScreen';
import GroundsScreen from '@/screens/GroundsScreen';
import ProfileScreen from '@/screens/ProfileScreen';
import WeekendScreen from '@/components/WeekendScreen';

function readEventParam(): string | null {
  return new URLSearchParams(window.location.search).get('event');
}

function readWeekendParam(): string[] | null {
  const raw = new URLSearchParams(window.location.search).get('weekend');
  if (!raw) return null;
  const ids = raw.split(',').filter(Boolean);
  return ids.length ? ids : null;
}

function Shell() {
  const { profile, group, loading, viewedGroup, setViewedGroupId, switchableGroups } =
    useAuth();
  const [tab, setTab] = useState<Tab>('calendar');
  const [openEventId, setOpenEventId] = useState<string | null>(readEventParam());
  const [weekendIds, setWeekendIds] = useState<string[] | null>(readWeekendParam());

  // Notification action buttons ("Идвам" / "Не идвам") post a message here.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as
        | { type: 'attendance-answer'; eventId: string; response: 'coming' | 'not_coming' }
        | { type: 'open-event'; eventId: string }
        | undefined;
      if (!data) return;
      if (data.type === 'attendance-answer') {
        supabase
          .from('event_responses')
          .upsert({
            event_id: data.eventId,
            user_id: profile?.id,
            response: data.response,
          })
          .then(() => setOpenEventId(data.eventId));
      } else if (data.type === 'open-event') {
        const id = new URL(data.eventId, window.location.origin).searchParams.get('event');
        if (id) setOpenEventId(id);
      }
    };
    window.navigator.serviceWorker?.addEventListener('message', onMessage);
    return () =>
      window.navigator.serviceWorker?.removeEventListener('message', onMessage);
  }, [profile?.id]);

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-forest-950">
        <img src="/icon-512.webp" alt="" className="h-12 w-12 animate-pulse rounded-2xl" />
      </div>
    );
  }

  if (!profile) return <AuthScreen />;

  if (!profile.group_id || !group) return <JoinGroupScreen />;

  const isAssocAdmin = !!profile.is_association_admin && !profile.is_demo;
  const shownGroup = viewedGroup ?? group;

  return (
    <div className="mx-auto min-h-dvh max-w-lg bg-cream-100">
      <NamePrompt />
      {group?.is_demo && <DemoBanner />}
      <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-stone-200/60 bg-cream-50/95 px-5 py-3 backdrop-blur">
        <img
          src="/icon-512.webp"
          alt=""
          className="h-7 w-7 rounded-lg object-cover"
        />
        <span className="font-display text-lg font-semibold text-forest-900">
          Авджии МТ
        </span>
        {isAssocAdmin && switchableGroups.length > 1 ? (
          <select
            value={shownGroup.id}
            onChange={(e) => setViewedGroupId(e.target.value === group.id ? null : e.target.value)}
            className="ml-auto max-w-[45%] truncate rounded-full border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-forest-800 outline-none focus:border-forest-500"
          >
            {switchableGroups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
                {g.id === group.id ? ' (вашата)' : ''}
              </option>
            ))}
          </select>
        ) : (
          <span className="ml-auto rounded-full bg-forest-100 px-3 py-1 text-xs font-semibold text-forest-800">
            {group.name}
          </span>
        )}
      </header>
      <main className="px-4 pb-28 pt-4">
        {tab === 'calendar' && (
          <CalendarScreen
            deepLinkEventId={openEventId}
            onDeepLinkHandled={() => setOpenEventId(null)}
          />
        )}
        {tab === 'distribution' && <DistributionScreen />}
        {tab === 'grounds' && <GroundsScreen />}
        {tab === 'profile' && <ProfileScreen />}
      </main>
      {weekendIds && (
        <WeekendScreen
          eventIds={weekendIds}
          onClose={() => {
            setWeekendIds(null);
            window.history.replaceState(null, '', window.location.pathname);
          }}
        />
      )}
      <BottomNav active={tab} onChange={setTab} />
    </div>
  );
}

function DemoBanner() {
  return (
    <div className="sticky top-0 z-40 flex items-center gap-2 bg-amber px-4 py-2 text-sm font-medium text-forest-950">
      <span className="flex-1">Демо режим – данните са измислени</span>
      <button
        onClick={() => supabase.auth.signOut()}
        className="rounded-full bg-forest-950/85 px-3 py-1 text-xs font-semibold text-cream-100 transition active:scale-95"
      >
        Изход
      </button>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}
