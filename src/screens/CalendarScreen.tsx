import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, TentTree } from 'lucide-react';
import { supabase, type EventItem, type EventResponse } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import {
  monthGrid,
  monthName,
  dayHeaders,
  toISODate,
  eventTypeStyle,
  formatDateBG,
} from '@/lib/date';
import EventModal from '@/components/EventModal';
import EventDetail from '@/components/EventDetail';
import ExtraHuntModal from '@/components/ExtraHuntModal';
import ErrorBoundary from '@/components/ErrorBoundary';

export default function CalendarScreen({
  deepLinkEventId,
  onDeepLinkHandled,
}: {
  deepLinkEventId?: string | null;
  onDeepLinkHandled?: () => void;
} = {}) {
  const { profile, group, viewedGroup } = useAuth();
  const shownGroup = viewedGroup ?? group;
  const isAssocAdmin = !!profile?.is_association_admin && !profile?.is_demo;
  const viewingOtherGroup = !!shownGroup && !!group && shownGroup.id !== group.id;
  // Association admins manage any group; everyone (incl. admins) can answer.
  const isAdmin = shownGroup
    ? (isAssocAdmin || (profile?.role === 'admin' && shownGroup.id === group?.id)) &&
      !profile?.is_demo
    : false;
  const canAnswer = !!profile && !profile.is_demo;

  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [events, setEvents] = useState<EventItem[]>([]);
  const [responses, setResponses] = useState<EventResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [showExtra, setShowExtra] = useState(false);
  const [editEvent, setEditEvent] = useState<EventItem | null>(null);
  const [detailEvent, setDetailEvent] = useState<EventItem | null>(null);

  async function load() {
    if (!shownGroup?.id) {
      setEvents([]);
      setResponses([]);
      setLoading(false);
      return;
    }
    const [evRes, respRes] = await Promise.all([
      supabase
        .from('events')
        .select('*, hunting_grounds(name)')
        .eq('group_id', shownGroup.id)
        .order('event_date', { ascending: true }),
      supabase.from('event_responses').select('*'),
    ]);
    if (evRes.data) setEvents(evRes.data);
    if (respRes.data) setResponses(respRes.data);
    setLoading(false);
  }

  useEffect(() => {
    setLoading(true);
    load();
  }, [shownGroup?.id]);

  // Open the event passed via ?event=<id> (notification tap) once loaded.
  useEffect(() => {
    if (!deepLinkEventId || loading) return;
    const ev = events.find((e) => e.id === deepLinkEventId);
    if (ev) {
      setDetailEvent(ev);
      onDeepLinkHandled?.();
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, [deepLinkEventId, loading, events]);

  const grid = useMemo(() => monthGrid(cursor.year, cursor.month), [cursor]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, EventItem[]>();
    for (const ev of events) {
      const list = map.get(ev.event_date) ?? [];
      list.push(ev);
      map.set(ev.event_date, list);
    }
    return map;
  }, [events]);

  const nowISO = toISODate(new Date());
  const upcoming = useMemo(
    () =>
      events
        .filter((e) => e.event_date >= nowISO)
        .sort((a, b) =>
          a.event_date === b.event_date
            ? a.start_time.localeCompare(b.start_time)
            : a.event_date.localeCompare(b.event_date)
        )
        .slice(0, 10),
    [events, nowISO]
  );

  const refresh = () => load();

  return (
    <div className="flex flex-col gap-6">
      {/* Month header */}
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-semibold text-forest-900">
          {monthName(cursor.month)} {cursor.year}
        </h1>
        <div className="flex items-center gap-1">
          <button
            onClick={() =>
              setCursor(({ year, month }) =>
                month === 0 ? { year: year - 1, month: 11 } : { year, month: month - 1 }
              )
            }
            aria-label="Предходен месец"
            className="flex h-11 w-11 items-center justify-center rounded-full bg-forest-100 text-forest-800 active:scale-95 transition"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            onClick={() =>
              setCursor(({ year, month }) =>
                month === 11 ? { year: year + 1, month: 0 } : { year, month: month + 1 }
              )
            }
            aria-label="Следващ месец"
            className="flex h-11 w-11 items-center justify-center rounded-full bg-forest-100 text-forest-800 active:scale-95 transition"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Calendar grid */}
      <div className="rounded-3xl bg-white p-3 shadow-sm border border-stone-100">
        <div className="grid grid-cols-7 mb-1">
          {dayHeaders().map((d) => (
            <div
              key={d}
              className="py-1 text-center text-xs font-semibold text-stone-400"
            >
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-y-1">
          {grid.map((d) => {
            const iso = toISODate(d);
            const inMonth = d.getMonth() === cursor.month;
            const isToday = iso === nowISO;
            const isPast = iso < nowISO;
            const dayEvents = eventsByDate.get(iso) ?? [];
            return (
              <button
                key={iso}
                onClick={() => dayEvents.length > 0 && setDetailEvent(dayEvents[0])}
                className={`relative flex aspect-square flex-col items-center justify-center rounded-xl text-sm ${
                  inMonth
                    ? isPast
                      ? 'text-stone-400'
                      : 'text-stone-800'
                    : 'text-stone-300'
                } ${isToday ? 'bg-forest-700 text-white font-bold' : ''}`}
              >
                {d.getDate()}
                <span className="mt-0.5 flex h-1.5 gap-0.5">
                  {dayEvents.slice(0, 3).map((ev) => {
                    const style = eventTypeStyle(ev.type);
                    return (
                      <span
                        key={ev.id}
                        className={`h-1.5 w-1.5 rounded-full ${
                          isPast ? 'bg-stone-300' : style.dot
                        } ${isToday ? 'ring-1 ring-white/60' : ''}`}
                      />
                    );
                  })}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Upcoming events */}
      <div className="flex items-center justify-between">
        <h2 className="font-display text-xl font-semibold text-forest-900">
          Предстоящи събития
        </h2>
        {isAdmin && (
          <div className="flex gap-2">
            <button
              onClick={() => setShowExtra(true)}
              className="flex items-center gap-1.5 rounded-full bg-moss-600 px-4 py-2.5 text-sm font-semibold text-white shadow active:scale-95 transition"
            >
              <TentTree className="h-4 w-4" />
              Допълнителен излет
            </button>
            <button
              onClick={() => setShowForm(true)}
              className="flex items-center gap-1.5 rounded-full bg-forest-700 px-4 py-2.5 text-sm font-semibold text-white shadow active:scale-95 transition"
            >
              <Plus className="h-4 w-4" />
              Събитие
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <p className="text-center text-sm text-stone-400">Зареждане...</p>
      ) : upcoming.length === 0 ? (
        <p className="rounded-3xl border border-dashed border-stone-300 bg-white/60 p-8 text-center text-sm text-stone-500">
          Няма предстоящи събития.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {upcoming.map((ev) => {
            const style = eventTypeStyle(ev.type);
            const isPast = ev.event_date < nowISO;
            const coming = responses.filter(
              (r) => r.event_id === ev.id && r.response === 'coming'
            ).length;
            return (
              <button
                key={ev.id}
                onClick={() => setDetailEvent(ev)}
                className={`flex items-stretch gap-3 rounded-3xl bg-white p-4 text-left shadow-sm border border-stone-100 active:scale-[0.99] transition ${
                  isPast ? 'opacity-60' : ''
                }`}
              >
                <div
                  className={`flex w-14 shrink-0 flex-col items-center justify-center rounded-2xl ${
                    isPast ? 'bg-stone-100' : style.bg
                  }`}
                >
                  <span className={`text-xl font-bold ${isPast ? 'text-stone-400' : 'text-forest-900'}`}>
                    {Number(ev.event_date.slice(8, 10))}
                  </span>
                  <span className="text-[10px] uppercase font-semibold text-stone-400">
                    {monthName(Number(ev.event_date.slice(5, 7)) - 1).slice(0, 3)}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <span
                    className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      isPast ? 'bg-stone-100 text-stone-400' : `${style.bg} ${style.text}`
                    }`}
                  >
                    {ev.type.charAt(0).toUpperCase() + ev.type.slice(1)}
                  </span>
                  {ev.hunting_grounds?.name ? (
                    <p className={`mt-1 font-display text-lg font-bold ${isPast ? 'text-stone-400' : 'text-forest-900'}`}>
                      {ev.hunting_grounds.name}
                    </p>
                  ) : (
                    <p className={`mt-1 font-display text-lg font-bold ${isPast ? 'text-stone-400' : 'text-stone-400'}`}>
                      Без мерия
                    </p>
                  )}
                  <p className={`text-sm font-medium ${isPast ? 'text-stone-400' : 'text-stone-700'}`}>
                    {formatDateBG(ev.event_date)} · {ev.start_time.slice(0, 5)} ч.
                  </p>
                  <p className="text-sm text-stone-500">
                    Сбор: {ev.start_time.slice(0, 5)} · {ev.meeting_point}
                  </p>
                </div>
                {!isPast && (
                  <div className="flex flex-col items-center justify-center">
                    <span className="text-lg font-bold text-forest-700">{coming}</span>
                    <span className="text-[10px] text-stone-400">идват</span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}

      {showForm && (
        <EventModal
          groupId={shownGroup?.id}
          onClose={() => setShowForm(false)}
          onSaved={() => {
            setShowForm(false);
            refresh();
          }}
        />
      )}
      {showExtra && (
        <ExtraHuntModal
          groupId={shownGroup?.id}
          onClose={() => setShowExtra(false)}
          onSaved={() => {
            setShowExtra(false);
            refresh();
          }}
        />
      )}
      {editEvent && (
        <EventModal
          event={editEvent}
          onClose={() => setEditEvent(null)}
          onSaved={() => {
            setEditEvent(null);
            refresh();
          }}
        />
      )}
      {detailEvent && (
        <ErrorBoundary key={detailEvent.id}>
          <EventDetail
            event={detailEvent}
            responses={responses}
            responsesChanged={refresh}
            canAnswer={canAnswer}
            viewingOtherGroup={viewingOtherGroup}
            otherGroupName={shownGroup?.name}
            onClose={() => setDetailEvent(null)}
            onEdit={isAdmin ? (ev) => { setDetailEvent(null); setEditEvent(ev); } : undefined}
            onDeleted={isAdmin ? () => { setDetailEvent(null); refresh(); } : undefined}
          />
        </ErrorBoundary>
      )}
    </div>
  );
}
