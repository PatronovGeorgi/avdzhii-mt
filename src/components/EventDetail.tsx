import { useEffect, useState } from 'react';
import { Check, X, HelpCircle, Pencil, Trash2, Bell } from 'lucide-react';
import Modal from './Modal';
import ConfirmDialog from './ConfirmDialog';
import ErrorBoundary from './ErrorBoundary';
import { supabase, type EventItem, type EventResponse } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import useProfiles, { profileName } from '@/hooks/useProfiles';
import { formatDateBG, formatTimeBG, eventTypeStyle } from '@/lib/date';
import { getEventWeather, weatherLine, type EventWeather } from '@/lib/weather';

interface Props {
  event: EventItem;
  responses: EventResponse[];
  responsesChanged: () => void;
  canAnswer?: boolean;
  viewingOtherGroup?: boolean;
  otherGroupName?: string;
  onClose: () => void;
  onEdit?: (event: EventItem) => void;
  onDeleted?: () => void;
}

export default function EventDetail({
  event,
  responses,
  responsesChanged,
  canAnswer = true,
  viewingOtherGroup = false,
  otherGroupName,
  onClose,
  onEdit,
  onDeleted,
}: Props) {
  const { profile } = useAuth();
  const profiles = useProfiles();
  const isAdmin = profile?.role === 'admin' && !profile?.is_demo;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState<string | null>(null);
  const [weather, setWeather] = useState<EventWeather | null | 'loading'>('loading');
  const [weatherFar, setWeatherFar] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const eventDate = new Date(`${event.event_date}T12:00:00`);
    const daysAhead = (eventDate.getTime() - Date.now()) / 86400000;
    if (daysAhead > 10) {
      if (alive) {
        setWeatherFar(true);
        setWeatherError(null);
      }
      return;
    }
    setWeatherFar(false);
    getEventWeather(event.event_date)
      .then((w) => {
        if (alive) {
          setWeather(w);
          setWeatherError(null);
        }
      })
      .catch((err: Error) => {
        if (alive) {
          setWeather(null);
          setWeatherError(err.message);
        }
      });
    return () => {
      alive = false;
    };
  }, [event.event_date]);

  const sendTestPush = async () => {
    setSending(true);
    setSendResult(null);
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) {
        setSendResult('Няма активна сесия.');
        return;
      }
      const res = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-push`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ mode: 'single', eventId: event.id }),
        }
      );
      const body = await res.json();
      if (!res.ok) {
        setSendResult(body?.error ?? 'Грешка при изпращане.');
      } else if (body.sent > 0) {
        setSendResult(
          `Изпратени: ${body.sent}${body.removed ? `, премахнати: ${body.removed}` : ''}`
        );
      } else {
        setSendResult('Няма устройства с включени известия.');
      }
    } catch {
      setSendResult('Грешка при изпращане.');
    } finally {
      setSending(false);
    }
  };

  const mine = responses.find(
    (r) => r.event_id === event.id && r.user_id === profile?.id
  );
  // Only this event's answers, one row per person (latest answer wins).
  const eventResponses = Array.from(
    new Map(
      responses
        .filter((r) => r.event_id === event.id)
        .sort((a, b) => a.updated_at.localeCompare(b.updated_at))
        .map((r) => [r.user_id, r])
    ).values()
  );
  const coming = eventResponses.filter((r) => r.response === 'coming');
  const notComing = eventResponses.filter((r) => r.response === 'not_coming');
  const answeredIds = new Set(eventResponses.map((r) => r.user_id));
  // Only members of the event's own group; demo visitors (guests) show up
  // only if they actually answered. An admin browsing another group is not
  // a member unless they answered there.
  const noAnswer = profiles.filter(
    (p) =>
      p.group_id === event.group_id &&
      !answeredIds.has(p.id) &&
      !p.is_demo
  );

  const setResponse = async (value: 'coming' | 'not_coming') => {
    if (!profile || busy) return;
    setBusy(true);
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
        .insert({ event_id: event.id, response: value });
    }
    setBusy(false);
    responsesChanged();
  };

  const removeResponse = async () => {
    if (!mine || busy) return;
    setBusy(true);
    await supabase.from('event_responses').delete().eq('id', mine.id);
    setBusy(false);
    responsesChanged();
  };

  const deleteEvent = async () => {
    await supabase.from('events').delete().eq('id', event.id);
    onDeleted?.();
  };

  const style = eventTypeStyle(event.type);

  const listBlock = (
    title: string,
    names: string[],
    icon: React.ReactNode,
    count: number,
    color: string
  ) => (
    <div>
      <div className="mb-2 flex items-center gap-2">
        {icon}
        <span className="text-sm font-semibold text-stone-700">{title}</span>
        <span
          className={`ml-auto flex h-7 min-w-7 items-center justify-center rounded-full px-2 text-xs font-bold text-white ${color}`}
        >
          {count}
        </span>
      </div>
      {names.length === 0 ? (
        <p className="rounded-2xl bg-stone-50 px-4 py-3 text-sm text-stone-400">
          Няма още
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {names.map((n) => (
            <li
              key={n}
              className="rounded-2xl bg-stone-50 px-4 py-2.5 text-sm text-stone-700"
            >
              {n}
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <Modal title={event.type.charAt(0).toUpperCase() + event.type.slice(1)} onClose={onClose}>
      <div className="flex flex-col gap-6">
        <div className={`rounded-2xl p-4 ${style.bg}`}>
          {event.hunting_grounds?.name ? (
            <p className="font-display text-2xl font-bold text-forest-900">
              {event.hunting_grounds.name}
            </p>
          ) : (
            <p className="font-display text-2xl font-bold text-stone-400">
              Без мерия
            </p>
          )}
          <p className="mt-1 text-sm font-medium text-stone-700">
            {formatDateBG(event.event_date)} · {formatTimeBG(event.start_time)} ч.
          </p>
          <p className="mt-0.5 text-sm text-stone-500">
            Сбор: {event.start_time.slice(0, 5)} · {event.meeting_point || '—'}
          </p>
          {event.notes && (
            <p className="mt-2 border-t border-stone-200/60 pt-2 text-sm leading-relaxed text-stone-600">
              {event.notes}
            </p>
          )}
        </div>

        {/* Weather */}
        <ErrorBoundary>
          <div>
            <p className="mb-2 text-sm font-semibold text-stone-700">Време</p>
            {weather === 'loading' ? (
              <p className="rounded-2xl bg-stone-50 px-4 py-3 text-sm text-stone-400">Зареждане...</p>
            ) : weatherFar || weatherError ? (
              <p className="rounded-2xl bg-stone-50 px-4 py-3 text-sm text-stone-500">
                {weatherFar ? 'Още няма прогноза.' : weatherError}
              </p>
            ) : weather === null ? (
              <p className="rounded-2xl bg-stone-50 px-4 py-3 text-sm text-stone-500">
                Прогнозата не е налична.
              </p>
            ) : (
              <div className="rounded-2xl bg-stone-50 px-4 py-3">
                <p className="text-sm leading-relaxed text-stone-700">{weatherLine(weather)}</p>
                <p className="mt-1 text-[11px] text-stone-400">Източник: Open-Meteo</p>
              </div>
            )}
          </div>
        </ErrorBoundary>

        {/* My answer (own group; assoc admins can test-answer anywhere) */}
        {canAnswer && (
          <div>
            <p className="mb-2 text-sm font-semibold text-stone-700">
              Твоят отговор
              {viewingOtherGroup && otherGroupName && (
                <span className="ml-2 text-xs font-medium text-stone-400">
                  (за „{otherGroupName}“)
                </span>
              )}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => setResponse('coming')}
                className={`flex items-center justify-center gap-2 rounded-2xl py-4 text-base font-semibold transition active:scale-[0.98] ${
                  mine?.response === 'coming'
                    ? 'bg-forest-600 text-white shadow'
                    : 'bg-forest-50 text-forest-800 border border-forest-200'
                }`}
              >
                <Check className="h-5 w-5" />
                Идвам
              </button>
              <button
                onClick={() => setResponse('not_coming')}
                className={`flex items-center justify-center gap-2 rounded-2xl py-4 text-base font-semibold transition active:scale-[0.98] ${
                  mine?.response === 'not_coming'
                    ? 'bg-red-600 text-white shadow'
                    : 'bg-red-50 text-red-800 border border-red-200'
                }`}
              >
                <X className="h-5 w-5" />
                Не идвам
              </button>
            </div>
            {mine && (
              <button
                onClick={removeResponse}
                className="mt-2 w-full rounded-2xl py-2.5 text-sm font-medium text-stone-500 transition active:scale-[0.98]"
              >
                Оттегли отговора
              </button>
            )}
          </div>
        )}

        {/* Lists */}
        {listBlock(
          'Идват',
          coming.map((r) =>
            profileName(profiles, r.user_id)
          ),
          <Check className="h-4 w-4 text-forest-600" />,
          coming.length,
          'bg-forest-600'
        )}
        {listBlock(
          'Не идват',
          notComing.map((r) =>
            profileName(profiles, r.user_id)
          ),
          <X className="h-4 w-4 text-red-500" />,
          notComing.length,
          'bg-red-500'
        )}
        {listBlock(
          'Не са отговорили',
          noAnswer.map((p) => p.full_name || p.email),
          <HelpCircle className="h-4 w-4 text-stone-400" />,
          noAnswer.length,
          'bg-stone-400'
        )}

        {isAdmin && (
          <div className="flex flex-col gap-3 border-t border-stone-200 pt-4">
            <button
              onClick={sendTestPush}
              disabled={sending}
              className="flex items-center justify-center gap-2 rounded-2xl bg-amber/15 py-3.5 font-semibold text-amber-dark transition active:scale-[0.98] disabled:opacity-60"
            >
              <Bell className="h-4 w-4" />
              {sending ? 'Изпращане...' : 'Изпрати известие сега'}
            </button>
            {sendResult && (
              <p className="text-center text-sm text-stone-500">{sendResult}</p>
            )}
          </div>
        )}
        {isAdmin && (
          <div className="flex gap-3">
            {onEdit && (
              <button
                onClick={() => onEdit(event)}
                className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-stone-100 py-3.5 font-semibold text-stone-700 transition active:scale-[0.98]"
              >
                <Pencil className="h-4 w-4" />
                Редактирай
              </button>
            )}
            {onDeleted && (
              <button
                onClick={() => setConfirmDelete(true)}
                className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-red-50 py-3.5 font-semibold text-red-700 transition active:scale-[0.98]"
              >
                <Trash2 className="h-4 w-4" />
                Изтрий
              </button>
            )}
          </div>
        )}
      </div>

      {confirmDelete && (
        <ConfirmDialog
          title="Изтриване на събитие"
          message="Сигурни ли сте, че искате да изтриете това събитие? Отговорите на членовете също ще бъдат изтрити."
          confirmLabel="Изтрий"
          onConfirm={deleteEvent}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </Modal>
  );
}
