import { useEffect, useState, type FormEvent } from 'react';
import Modal from './Modal';
import { supabase, type HuntingGround } from '@/lib/supabase';

interface Props {
  groupId?: string | null;
  onClose: () => void;
  onSaved: () => void;
}

export default function ExtraHuntModal({ groupId, onClose, onSaved }: Props) {
  const [date, setDate] = useState('');
  const [time, setTime] = useState('06:30');
  const [groundId, setGroundId] = useState('');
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
    if (!groupId) {
      setError('Няма група — не може да се създаде излет.');
      return;
    }
    const { error: insertError } = await supabase.from('events').insert({
      type: 'лов',
      event_date: date,
      start_time: time,
      meeting_point: 'Сбор по традиция',
      ground_id: groundId || null,
      notes: 'Допълнителен излет',
      source: 'extra',
      group_id: groupId,
    });
    setBusy(false);
    if (insertError) {
      setError('Не успя да се запази. Проверете правата си.');
      return;
    }
    onSaved();
  };

  return (
    <Modal title="Допълнителен излет" onClose={onClose}>
      <p className="rounded-2xl bg-forest-50 border border-forest-100 px-4 py-3 text-sm leading-relaxed text-forest-800">
        Допълнителен лов ден извън редовната ротация (например за празниците
        24–25 декември). Не променя разпределението на двойките мерии.
      </p>

      <form onSubmit={submit} className="mt-4 flex flex-col gap-4">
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
            <span className="text-sm font-medium text-stone-700">Час на събиране</span>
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
          <span className="text-sm font-medium text-stone-700">Мерия</span>
          <select
            required
            value={groundId}
            onChange={(e) => setGroundId(e.target.value)}
            className="rounded-2xl border border-stone-200 bg-white px-4 py-3.5 text-base outline-none focus:border-forest-500 focus:ring-2 focus:ring-forest-500/20"
          >
            <option value="" disabled>
              — Изберете мерия —
            </option>
            {grounds.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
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
          {busy ? 'Запазване...' : 'Запази излета'}
        </button>
      </form>
    </Modal>
  );
}
