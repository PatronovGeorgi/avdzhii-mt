import { useEffect, useState, type FormEvent } from 'react';
import Modal from './Modal';
import { supabase, type EventItem, type EventType, type HuntingGround } from '@/lib/supabase';

const EVENT_TYPES: EventType[] = ['хранене', 'лов', 'друго'];

interface Props {
  event?: EventItem;
  groupId?: string | null;
  onClose: () => void;
  onSaved: () => void;
}

export default function EventModal({ event, groupId, onClose, onSaved }: Props) {
  const [type, setType] = useState<EventType>(event?.type ?? 'хранене');
  const [date, setDate] = useState(event?.event_date ?? '');
  const [time, setTime] = useState(event?.start_time?.slice(0, 5) ?? '');
  const [meetingPoint, setMeetingPoint] = useState(event?.meeting_point ?? '');
  const [groundId, setGroundId] = useState(event?.ground_id ?? '');
  const [notes, setNotes] = useState(event?.notes ?? '');
  const [grounds, setGrounds] = useState<HuntingGround[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase
      .from('hunting_grounds')
      .select('*')
      .order('name')
      .then(({ data }) => {
        if (data) setGrounds(data);
      });
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const payload = {
      type,
      event_date: date,
      start_time: time,
      meeting_point: meetingPoint.trim(),
      ground_id: groundId || null,
      notes: notes.trim(),
      group_id: groupId,
      ...(event ? { is_edited: true } : {}),
    };
    if (!event && !groupId) {
      setError('Няма група — не може да се създаде събитие.');
      return;
    }
    const { error } = event
      ? await supabase.from('events').update(payload).eq('id', event.id)
      : await supabase.from('events').insert(payload);
    setBusy(false);
    if (error) {
      setError('Не влезна: проверете данните и правата си.');
      return;
    }
    onSaved();
  };

  return (
    <Modal title={event ? 'Редакция на събитие' : 'Ново събитие'} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div>
          <span className="mb-1.5 block text-sm font-medium text-stone-700">Вид</span>
          <div className="grid grid-cols-3 gap-2">
            {EVENT_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setType(t)}
                className={`rounded-2xl py-3 text-sm font-semibold capitalize transition active:scale-[0.98] ${
                  type === t
                    ? 'bg-forest-700 text-white shadow'
                    : 'bg-stone-100 text-stone-600'
                }`}
              >
                {t.charAt(0).toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-stone-700">Дата</span>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-2xl border border-stone-200 bg-white px-4 py-3.5 text-base outline-none focus:border-forest-500 focus:ring-2 focus:ring-forest-500/20"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-stone-700">Час</span>
            <input
              type="time"
              required
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="rounded-2xl border border-stone-200 bg-white px-4 py-3.5 text-base outline-none focus:border-forest-500 focus:ring-2 focus:ring-forest-500/20"
            />
          </label>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-stone-700">Място за събиране</span>
          <input
            type="text"
            required
            value={meetingPoint}
            onChange={(e) => setMeetingPoint(e.target.value)}
            placeholder="напр. Стилбата при лобното място"
            className="rounded-2xl border border-stone-200 bg-white px-4 py-3.5 text-base outline-none focus:border-forest-500 focus:ring-2 focus:ring-forest-500/20"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-stone-700">Мерия (опционално)</span>
          <select
            value={groundId}
            onChange={(e) => setGroundId(e.target.value)}
            className="rounded-2xl border border-stone-200 bg-white px-4 py-3.5 text-base outline-none focus:border-forest-500 focus:ring-2 focus:ring-forest-500/20"
          >
            <option value="">— Без мерия —</option>
            {grounds.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-stone-700">Бележки</span>
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Допълнителна информация..."
            className="resize-none rounded-2xl border border-stone-200 bg-white px-4 py-3.5 text-base outline-none focus:border-forest-500 focus:ring-2 focus:ring-forest-500/20"
          />
        </label>

        {error && (
          <p className="rounded-2xl bg-red-50 border border-red-100 px-4 py-3 text-sm text-red-700">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="rounded-2xl bg-forest-700 py-4 text-base font-semibold text-white shadow-lg transition active:scale-[0.98] disabled:opacity-60"
        >
          {busy ? 'Запазване...' : 'Запази'}
        </button>
      </form>
    </Modal>
  );
}
