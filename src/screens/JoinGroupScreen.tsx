import { useState, type FormEvent } from 'react';
import { Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';

/** Shown after login when the user has not joined a group yet. */
export default function JoinGroupScreen() {
  const { profile, reloadProfile } = useAuth();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!profile || profile.group_id) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) {
      setError('Въведете код за група.');
      return;
    }
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc('join_group', {
      p_code: trimmed,
    });
    setBusy(false);
    if (error) {
      setError(
        error.message.includes('Невалиден')
          ? 'Невалиден код. Проверете и опитайте отново.'
          : error.message
      );
      return;
    }
    await reloadProfile();
  };

  return (
    <div className="flex min-h-dvh flex-col bg-forest-950">
      <div className="flex flex-1 flex-col justify-center px-6 py-12">
        <div className="mx-auto w-full max-w-sm">
          <div className="mb-10 flex flex-col items-center text-center">
            <div className="mb-4 h-20 w-20 overflow-hidden rounded-3xl shadow-lg">
              <img
                src="/icon-512.webp"
                alt="Авджии МТ"
                className="h-full w-full object-cover"
              />
            </div>
            <h1 className="font-display text-3xl font-semibold text-cream-100">
              Авджии МТ
            </h1>
            <p className="mt-2 text-sm text-forest-200">
              Въведете кода на групата, към която принадлежите
            </p>
          </div>

          <div className="rounded-3xl bg-cream-50 p-6 shadow-xl">
            <form onSubmit={submit} className="flex flex-col gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="flex items-center gap-1.5 text-sm font-medium text-stone-700">
                  <Users className="h-4 w-4 text-forest-700" />
                  Код за група
                </span>
                <input
                  type="text"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="напр. SNAYPERI1"
                  className="rounded-2xl border border-stone-200 bg-white px-4 py-3.5 text-center text-lg font-semibold tracking-widest outline-none transition focus:border-forest-500 focus:ring-2 focus:ring-forest-500/20"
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
                className="mt-2 rounded-2xl bg-forest-700 py-4 text-base font-semibold text-white shadow-lg transition active:scale-[0.98] disabled:opacity-60"
              >
                {busy ? 'Проверка...' : 'Присъединяване'}
              </button>

              <p className="text-center text-xs leading-relaxed text-stone-500">
                Кодът се дава от администратора на групата. Влизате като{' '}
                {profile.email}.
              </p>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
