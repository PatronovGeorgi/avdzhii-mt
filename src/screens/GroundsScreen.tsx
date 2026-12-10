import { useEffect, useState, type FormEvent } from 'react';
import { MapPin, Plus, Pencil, Trash2, Users } from 'lucide-react';
import Modal from '@/components/Modal';
import ConfirmDialog from '@/components/ConfirmDialog';
import { supabase, type HuntingGround } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { toISODate, monthName } from '@/lib/date';

interface RotationPair {
  position: number;
  ground_saturday: string;
  ground_sunday: string;
}

interface OverviewRow {
  group: string;
  position: number;
}

/** Saturday of the current weekend (or the upcoming one). */
function currentSaturday(): Date {
  const now = new Date();
  const dow = now.getDay(); // 0=Sun..6=Sat
  const sat = new Date(now);
  if (dow === 0) sat.setDate(sat.getDate() - 1);
  else if (dow !== 6) sat.setDate(sat.getDate() + (6 - dow));
  return sat;
}

export default function GroundsScreen() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin' && !profile?.is_demo;

  const [grounds, setGrounds] = useState<HuntingGround[]>([]);
  const [pairs, setPairs] = useState<RotationPair[]>([]);
  const [weekendGroups, setWeekendGroups] = useState<Map<number, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<HuntingGround | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<HuntingGround | null>(null);

  async function load() {
    const [gRes, pRes, oRes] = await Promise.all([
      supabase.from('hunting_grounds').select('*').order('name'),
      supabase.from('rotation_pairs').select('*').order('position'),
      supabase.rpc('rotation_overview', { p_start_date: toISODate(currentSaturday()) }),
    ]);
    if (gRes.data) setGrounds(gRes.data);
    if (pRes.data) setPairs(pRes.data);
    const map = new Map<number, string>();
    if (oRes.data) {
      for (const row of oRes.data as OverviewRow[]) {
        map.set(row.position, row.group);
      }
    }
    setWeekendGroups(map);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  const groundById = (id: string) => grounds.find((g) => g.id === id);
  const pairedIds = new Set(pairs.flatMap((p) => [p.ground_saturday, p.ground_sunday]));
  const otherGrounds = grounds.filter((g) => !pairedIds.has(g.id));

  const sat = currentSaturday();
  const weekendLabel = `${sat.getDate()} ${monthName(sat.getMonth()).toLowerCase()}`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-semibold text-forest-900">
          Мерии
        </h1>
        {isAdmin && (
          <button
            onClick={() => setCreating(true)}
            className="flex items-center gap-1.5 rounded-full bg-forest-700 px-4 py-2.5 text-sm font-semibold text-white shadow active:scale-95 transition"
          >
            <Plus className="h-4 w-4" />
            Мерия
          </button>
        )}
      </div>

      {loading ? (
        <p className="text-center text-sm text-stone-400">Зареждане...</p>
      ) : (
        <>
          {/* Rotation pairs in rotation order */}
          <div className="flex flex-col gap-3">
            {pairs.map((p) => {
              const satGround = groundById(p.ground_saturday);
              const sunGround = groundById(p.ground_sunday);
              const groupHere = weekendGroups.get(p.position);
              return (
                <div
                  key={p.position}
                  className={`rounded-3xl bg-white p-5 shadow-sm border ${
                    groupHere ? 'border-forest-200' : 'border-stone-100'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-display text-lg font-semibold text-forest-900">
                      {p.position}. {satGround?.name ?? '—'} / {sunGround?.name ?? '—'}
                    </p>
                    {groupHere && (
                      <span className="flex shrink-0 items-center gap-1 rounded-full bg-forest-100 px-2.5 py-1 text-xs font-semibold text-forest-800">
                        <Users className="h-3.5 w-3.5" />
                        {groupHere}
                      </span>
                    )}
                  </div>
                  <div className="mt-3 flex flex-col gap-1">
                    {[
                      { label: 'Събота', ground: satGround },
                      { label: 'Неделя', ground: sunGround },
                    ].map(({ label, ground }) =>
                      ground ? (
                        <div key={label} className="flex items-center gap-2">
                          <span className="w-16 shrink-0 text-xs font-semibold uppercase text-stone-400">
                            {label}
                          </span>
                          <span className="min-w-0 flex-1 text-sm text-stone-700">
                            {ground.name}
                          </span>
                          {isAdmin && (
                            <>
                              <button
                                onClick={() => setEditing(ground)}
                                aria-label={`Редактирай ${ground.name}`}
                                className="flex h-8 w-8 items-center justify-center rounded-full bg-stone-100 text-stone-600 active:scale-95 transition"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                onClick={() => setDeleting(ground)}
                                aria-label={`Изтрий ${ground.name}`}
                                className="flex h-8 w-8 items-center justify-center rounded-full bg-red-50 text-red-600 active:scale-95 transition"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      ) : null
                    )}
                  </div>
                </div>
              );
            })}
            <p className="text-center text-xs text-stone-400">
              Този уикенд ({weekendLabel}) всяка група е на показаната двойка.
            </p>
          </div>

          {otherGrounds.length > 0 && (
            <div className="flex flex-col gap-3">
              <h2 className="mt-2 font-display text-lg font-semibold text-forest-900">
                Други мерии
              </h2>
              {otherGrounds.map((g) => (
                <GroundCard
                  key={g.id}
                  ground={g}
                  isAdmin={isAdmin}
                  onEdit={() => setEditing(g)}
                  onDelete={() => setDeleting(g)}
                />
              ))}
            </div>
          )}
        </>
      )}

      {(creating || editing) && (
        <GroundModal
          ground={editing ?? undefined}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
          onSaved={() => {
            setCreating(false);
            setEditing(null);
            load();
          }}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="Изтриване на мерия"
          message={`Сигурни ли сте, че искате да изтриете „${deleting.name}"? Събитията, свързани с нея, ще останат, но без мерия.`}
          confirmLabel="Изтрий"
          onConfirm={async () => {
            await supabase
              .from('hunting_grounds')
              .delete()
              .eq('id', deleting.id);
            setDeleting(null);
            load();
          }}
          onCancel={() => setDeleting(null)}
        />
      )}
    </div>
  );
}

function GroundCard({
  ground,
  isAdmin,
  onEdit,
  onDelete,
}: {
  ground: HuntingGround;
  isAdmin: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="rounded-3xl bg-white p-5 shadow-sm border border-stone-100">
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-forest-100">
          <MapPin className="h-5 w-5 text-forest-700" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-stone-900">{ground.name}</p>
          {ground.description && (
            <p className="mt-1 text-sm leading-relaxed text-stone-500">
              {ground.description}
            </p>
          )}
        </div>
        {isAdmin && (
          <div className="flex gap-1">
            <button
              onClick={onEdit}
              aria-label={`Редактирай ${ground.name}`}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-stone-100 text-stone-600 active:scale-95 transition"
            >
              <Pencil className="h-4 w-4" />
            </button>
            <button
              onClick={onDelete}
              aria-label={`Изтрий ${ground.name}`}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-red-50 text-red-600 active:scale-95 transition"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function GroundModal({
  ground,
  onClose,
  onSaved,
}: {
  ground?: HuntingGround;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(ground?.name ?? '');
  const [description, setDescription] = useState(ground?.description ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const payload = { name: name.trim(), description: description.trim() };
    const { error } = ground
      ? await supabase.from('hunting_grounds').update(payload).eq('id', ground.id)
      : await supabase.from('hunting_grounds').insert(payload);
    setBusy(false);
    if (error) {
      setError('Не успя да се запази. Само администратор може да променя мериите.');
      return;
    }
    onSaved();
  };

  return (
    <Modal title={ground ? 'Редакция на мерия' : 'Нова мерия'} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-stone-700">Име</span>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="напр. Мерия „Старата гора“"
            className="rounded-2xl border border-stone-200 bg-white px-4 py-3.5 text-base outline-none focus:border-forest-500 focus:ring-2 focus:ring-forest-500/20"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-stone-700">Описание</span>
          <textarea
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Подробности за мястото, достъпа..."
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
