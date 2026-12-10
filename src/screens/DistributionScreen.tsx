import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, CalendarDays } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { monthName, toISODate } from '@/lib/date';

interface RotationRow {
  group: string;
  position: number;
  saturday: string;
  sunday: string;
}

/** Next Saturday on/after `from` (or this Saturday if in the past). */
function upcomingSaturday(): Date {
  const now = new Date();
  const dow = now.getDay(); // 0=Sun..6=Sat
  const daysToSat = (6 - dow + 7) % 7;
  const sat = new Date(now);
  sat.setDate(sat.getDate() + daysToSat);
  return sat;
}

export default function DistributionScreen() {
  const [weekSat, setWeekSat] = useState<Date>(upcomingSaturday);
  const [rows, setRows] = useState<RotationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const satISO = toISODate(weekSat);
  const sunISO = useMemo(() => toISODate(new Date(weekSat.getTime() + 86400000)), [weekSat]);

  useEffect(() => {
    setLoading(true);
    setError(null);
    supabase
      .rpc('rotation_overview', { p_start_date: satISO })
      .then(({ data, error }) => {
        if (error) {
          setError('Не успя да се зареди разпределението.');
          setRows([]);
        } else {
          setRows((data as RotationRow[]) ?? []);
        }
        setLoading(false);
      });
  }, [satISO]);

  const prevWeek = () =>
    setWeekSat((d) => new Date(d.getTime() - 7 * 86400000));
  const nextWeek = () =>
    setWeekSat((d) => new Date(d.getTime() + 7 * 86400000));

  const label = `${Number(satISO.slice(8, 10))} ${monthName(Number(satISO.slice(5, 7)) - 1).toLowerCase()} – ${Number(sunISO.slice(8, 10))} ${monthName(Number(sunISO.slice(5, 7)) - 1).toLowerCase()}`;

  return (
    <div className="flex flex-col gap-5">
      <h1 className="font-display text-2xl font-semibold text-forest-900">
        Разпределение
      </h1>

      <div className="flex items-center justify-between rounded-3xl bg-white p-3 shadow-sm border border-stone-100">
        <button
          onClick={prevWeek}
          aria-label="Предходна седмица"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-forest-100 text-forest-800 active:scale-95 transition"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <div className="flex flex-col items-center">
          <span className="flex items-center gap-1.5 text-xs font-medium uppercase text-stone-400">
            <CalendarDays className="h-3.5 w-3.5" />
            Събота / Неделя
          </span>
          <span className="font-display text-lg font-semibold text-forest-900">
            {label}
          </span>
        </div>
        <button
          onClick={nextWeek}
          aria-label="Следваща седмица"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-forest-100 text-forest-800 active:scale-95 transition"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {loading ? (
        <p className="text-center text-sm text-stone-400">Зареждане...</p>
      ) : error ? (
        <p className="rounded-2xl bg-red-50 border border-red-100 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      ) : rows.length === 0 ? (
        <p className="rounded-3xl border border-dashed border-stone-300 bg-white/60 p-8 text-center text-sm text-stone-500">
          Още никоя група не си е задала начална позиция.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {rows.map((r) => (
            <div
              key={r.group}
              className="rounded-3xl bg-white p-5 shadow-sm border border-stone-100"
            >
              <div className="flex items-center justify-between">
                <p className="font-semibold text-stone-900">{r.group}</p>
                <span className="rounded-full bg-forest-100 px-2.5 py-0.5 text-xs font-semibold text-forest-800">
                  Позиция {r.position}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <div className="rounded-2xl bg-moss-500/10 p-3">
                  <p className="text-[11px] font-semibold uppercase text-stone-500">
                    Събота
                  </p>
                  <p className="text-sm font-semibold text-forest-900">
                    {r.saturday}
                  </p>
                </div>
                <div className="rounded-2xl bg-amber/10 p-3">
                  <p className="text-[11px] font-semibold uppercase text-stone-500">
                    Неделя
                  </p>
                  <p className="text-sm font-semibold text-forest-900">
                    {r.sunday}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
