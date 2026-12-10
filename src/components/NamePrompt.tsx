import { useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';

/** Shown after the first login when the member has not set a name yet.
 *  Demo visitors are skipped — they browse as "Демо посетител". */
export default function NamePrompt() {
  const { profile, reloadProfile } = useAuth();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!profile || profile.is_demo || profile.full_name) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase
      .from('profiles')
      .update({ full_name: name.trim() })
      .eq('id', profile.id);
    setBusy(false);
    if (error) {
      setError('Не успя да се запази. Опитайте отново.');
      return;
    }
    await reloadProfile();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-forest-950/80" />
      <div className="relative z-10 w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-cream-50 p-6 shadow-2xl">
        <h2 className="font-display text-xl font-semibold text-forest-900">
          Добре дошли!
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-stone-600">
          Име и фамилия или прякор. Името ще виждат останалите членове при
          събитията.
        </p>
        <form onSubmit={submit} className="mt-4 flex flex-col gap-4">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Иван Петров"
            className="rounded-2xl border border-stone-200 bg-white px-4 py-3.5 text-base outline-none transition focus:border-forest-500 focus:ring-2 focus:ring-forest-500/20"
          />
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
      </div>
    </div>
  );
}
