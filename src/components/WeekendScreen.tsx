import { useEffect, useState } from 'react';
import { Check, X, CalendarDays } from 'lucide-react';
import { supabase, type EventItem, type EventResponse } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { formatDateBG, eventTypeStyle } from '@/lib/date';

interface Props {
  eventIds: string[];
  onClose: () => void;
}

/** Weekend answer screen opened from the Thursday notification:
 *  one card per day (Sat/Sun), answered separately. */
export default function WeekendScreen({ eventIds, onClose }: Props) {
  const { profile } = useAuth();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [responses, setResponses] = useState<EventResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const [evRes, respRes] = await Promise.all([
        supabase
          .from('events')
          .select('*, hunting_grounds(name)')
          .in('id', eventIds)
          .order('event_date'),
        supabase.from('event_responses').select('*').in('event_id', eventIds),
      ]);
      if (!alive) return;
      if (evRes.error) {
        setLoadError(evRes.error.message);
      } else {
        setEvents(evRes.data ?? []);
      }
      if (respRes.data) setResponses(respRes.data);
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [eventIds]);

  const answer = async (eventIdsIn: string[], value: 'coming' | 'not_coming') => {
    if (!profile || busyId) return;
    const key = eventIdsIn.join(',');
    setBusyId(key);
    await Promise.all(
      eventIdsIn.map(async (eventId) => {
        const mine = responses.find(
          (r) => r.event_id === eventId && r.user_id === profile.id
        );
        if (mine) {
          if (mine.response !== value) {
            await supabase
              .from('event_responses')
              .update({ response: value, updated_at: new Date().toISOString() })
              .eq('id', mine.id);
          }
        } else {
          await supabase
            .from('event_responses')
            .insert({ event_id: eventId, response: value });
        }
      })
    );
    const { data } = await supabase
      .from('event_responses')
      .select('*')
      .in('event_id', eventIds);
    if (data) setResponses(data);
    setBusyId(null);
  };

  const bothIds = events.map((e) => e.id);
  // Top buttons light up only when EVERY day has that answer.
  const allComing =
    events.length > 0 &&
    events.every((ev) =>
      responses.find(
        (r) => r.event_id === ev.id && r.user_id === profile?.id && r.response === 'coming'
      )
    );
  const allNotComing =
    events.length > 0 &&
    events.every((ev) =>
      responses.find(
        (r) => r.event_id === ev.id && r.user_id === profile?.id && r.response === 'not_coming'
      )
    );

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-cream-100">
      <header className="flex items-center gap-3 border-b border-stone-200/60 bg-cream-50 px-5 py-4">
        <CalendarDays className="h-5 w-5 text-forest-700" />
        <span className="font-display text-lg font-semibold text-forest-900">
          Уикенд – идваш ли?
        </span>
        <button
          onClick={onClose}
          className="ml-auto rounded-full bg-forest-100 px-4 py-2 text-sm font-semibold text-forest-800 transition active:scale-95"
        >
          Готово
        </button>
      </header>
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-5">
        {loading ? (
          <p className="text-center text-sm text-stone-400">Зареждане...</p>
        ) : loadError ? (
          <>
            <p className="text-center text-sm text-red-700">
              Не успя да се зареди уикендът.
            </p>
            <p className="text-center text-xs text-stone-400">{loadError}</p>
          </>
        ) : events.length === 0 ? (
          <p className="text-center text-sm text-stone-400">
            Събитието вече не съществува.
          </p>
        ) : (
          (
            <>
              {bothIds.length > 1 && (
                <div className="grid grid-cols-2 gap-3">
                  <button
                    onClick={() => answer(bothIds, 'coming')}
                    disabled={!!busyId}
                    className={`flex items-center justify-center gap-2 rounded-2xl border py-3.5 text-sm font-semibold transition active:scale-[0.98] disabled:opacity-60 ${
                      allComing
                        ? 'border-forest-600 bg-forest-600 text-white shadow'
                        : 'border-forest-300 bg-white text-forest-800'
                    }`}
                  >
                    <Check className="h-4 w-4" />
                    Идвам и двата дни
                  </button>
                  <button
                    onClick={() => answer(bothIds, 'not_coming')}
                    disabled={!!busyId}
                    className={`flex items-center justify-center gap-2 rounded-2xl border py-3.5 text-sm font-semibold transition active:scale-[0.98] disabled:opacity-60 ${
                      allNotComing
                        ? 'border-red-600 bg-red-600 text-white shadow'
                        : 'border-red-200 bg-white text-red-800'
                    }`}
                  >
                    <X className="h-4 w-4" />
                    Не идвам
                  </button>
                </div>
              )}
              {events.map((ev) => {
            const mine = responses.find(
              (r) => r.event_id === ev.id && r.user_id === profile?.id
            );
            const style = eventTypeStyle(ev.type);
            return (
              <div
                key={ev.id}
                className="rounded-3xl border border-stone-100 bg-white p-4 shadow-sm"
              >
                <div className={`rounded-2xl p-3 ${style.bg}`}>
                  <p className="font-display text-xl font-bold text-forest-900">
                    {ev.hunting_grounds?.name || 'Без мерия'}
                  </p>
                  <p className="mt-0.5 text-sm font-medium text-stone-700">
                    {formatDateBG(ev.event_date)} · {ev.start_time.slice(0, 5)} ч.
                  </p>
                  <p className="mt-0.5 text-sm text-stone-500">
                    Сбор: {ev.start_time.slice(0, 5)} · {ev.meeting_point || '—'}
                  </p>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <button
                    onClick={() => answer([ev.id], 'coming')}
                    disabled={busyId === ev.id}
                    className={`flex items-center justify-center gap-2 rounded-2xl py-3.5 text-base font-semibold transition active:scale-[0.98] disabled:opacity-60 ${
                      mine?.response === 'coming'
                        ? 'bg-forest-600 text-white shadow'
                        : 'border border-forest-200 bg-forest-50 text-forest-800'
                    }`}
                  >
                    <Check className="h-5 w-5" />
                    Идвам
                  </button>
                  <button
                    onClick={() => answer([ev.id], 'not_coming')}
                    disabled={busyId === ev.id}
                    className={`flex items-center justify-center gap-2 rounded-2xl py-3.5 text-base font-semibold transition active:scale-[0.98] disabled:opacity-60 ${
                      mine?.response === 'not_coming'
                        ? 'bg-red-600 text-white shadow'
                        : 'border border-red-200 bg-red-50 text-red-800'
                    }`}
                  >
                    <X className="h-5 w-5" />
                    Не идвам
                  </button>
                </div>
              </div>
            );
              })}
            </>
          )
        )}
      </div>
    </div>
  );
}
