import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, MailCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';

const RESEND_SECONDS = 60;
// The server's OTP length is a Dashboard setting and has changed before,
// so accept anything in the valid range (6–10) instead of hard-coding it.
const MIN_CODE = 6;
const MAX_CODE = 10;
const AUTO_SUBMIT_DELAY = 800;

function GoogleLogo({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z"
      />
    </svg>
  );
}

export default function AuthScreen() {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resent, setResent] = useState(false);
  const [waitLeft, setWaitLeft] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);
  const autoTimer = useRef<number | undefined>(undefined);

  const clearAutoTimer = () => {
    if (autoTimer.current !== undefined) {
      window.clearTimeout(autoTimer.current);
      autoTimer.current = undefined;
    }
  };

  useEffect(() => clearAutoTimer, []);

  useEffect(() => {
    if (waitLeft <= 0) return;
    const t = setTimeout(() => setWaitLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [waitLeft]);

  useEffect(() => {
    if (step === 'code') codeRef.current?.focus();
  }, [step]);

  const translateSendError = (msg: string): string => {
    if (msg.includes('rate limit') || msg.includes('too many') || msg.includes('429'))
      return 'Твърде много опити. Изчакайте малко и опитайте отново.';
    if (msg.includes('Invalid') || msg.includes('email address'))
      return 'Невалидна ел. поща.';
    return 'Не успя да се изпрати кодът. Опитайте отново.';
  };

  const translateVerifyError = (msg: string): string => {
    if (msg.includes('expired'))
      return 'Кодът е изтекъл. Изпратете нов код.';
    if (msg.includes('invalid') || msg.includes('Token') || msg.includes('incorrect'))
      return 'Грешен код. Проверете и опитайте отново.';
    if (msg.includes('rate limit') || msg.includes('429'))
      return 'Твърде много опити. Изчакайте малко и опитайте отново.';
    return 'Грешен код или възникна грешка. Опитайте отново.';
  };

  const sendCode = async (targetEmail: string): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithOtp({
      email: targetEmail,
      options: { shouldCreateUser: true },
    });
    setBusy(false);
    if (error) {
      setError(translateSendError(error.message));
      return false;
    }
    setStep('code');
    setCode('');
    clearAutoTimer();
    setWaitLeft(RESEND_SECONDS);
    setResent(false);
    return true;
  };

  const submitEmail = async (e: FormEvent) => {
    e.preventDefault();
    await sendCode(email.trim());
  };

  const resend = async () => {
    if (waitLeft > 0) return;
    const ok = await sendCode(email.trim());
    if (ok) setResent(true);
  };

  const verifyCode = async (value: string) => {
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: value,
      type: 'email',
    });
    if (error) {
      setCode('');
      setError(translateVerifyError(error.message));
      setBusy(false);
    }
    // On success the onAuthStateChange listener picks up the session.
  };

  const onCodeChange = (raw: string) => {
    // Accept pasting the whole code at once; keep digits only.
    const digits = raw.replace(/\D/g, '').slice(0, MAX_CODE);
    setCode(digits);
    clearAutoTimer();
    // Auto-login once the code stops changing for a moment.
    if (digits.length >= MIN_CODE && !busy) {
      autoTimer.current = window.setTimeout(() => verifyCode(digits), AUTO_SUBMIT_DELAY);
    }
  };

  const submitCode = async (e: FormEvent) => {
    e.preventDefault();
    clearAutoTimer();
    if (code.length >= MIN_CODE && !busy) await verifyCode(code);
  };

  const signInWithDemo = async () => {
    setError(null);
    setBusy(true);
    const { error } = await supabase.auth.signInAnonymously();
    setBusy(false);
    if (error) {
      setError('Демо режимът не стартира. Опитайте отново.');
    }
    // On success the onAuthStateChange listener picks up the session;
    // the signup trigger puts the visitor into the demo group.
  };

  const signInWithGoogle = async () => {
    setError(null);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        // Come back to the app itself (works in the installed PWA on Android).
        redirectTo: window.location.origin,
      },
    });
    if (error) {
      setError(
        'Входът с Google не успя. Използвайте кода по имейл или опитайте отново.'
      );
    }
    // On success the browser goes to Google and back; the session is
    // picked up by the onAuthStateChange listener in AuthProvider.
  };

  return (
    <div className="flex min-h-dvh flex-col bg-forest-950">
      <div className="flex flex-1 flex-col justify-center px-6 py-12">
        <div className="mx-auto w-full max-w-sm">
          <div className="mb-10 flex flex-col items-center text-center">
            <div className="mb-4 h-20 w-20 overflow-hidden rounded-3xl shadow-lg">
              <img
                src="/icon-512.webp"
                alt="Ловен Клуб"
                className="h-full w-full object-cover"
              />
            </div>
            <h1 className="font-display text-3xl font-semibold text-cream-100">
              Авджии МТ
            </h1>
            <p className="mt-2 text-sm text-forest-200">
              Календар, мерии и посещаемост за дружеството
            </p>
          </div>

          <div className="rounded-3xl bg-cream-50 p-6 shadow-xl">
            {step === 'email' ? (
              <div className="flex flex-col gap-4">
                <button
                  type="button"
                  onClick={signInWithGoogle}
                  disabled={busy}
                  className="flex items-center justify-center gap-3 rounded-2xl bg-white border border-stone-300 py-4 text-base font-semibold text-stone-800 shadow-sm transition active:scale-[0.98] disabled:opacity-60"
                >
                  <GoogleLogo />
                  Вход с Google
                </button>

                <button
                  type="button"
                  onClick={signInWithDemo}
                  disabled={busy}
                  className="rounded-2xl border border-forest-300 bg-forest-50 py-3.5 text-sm font-semibold text-forest-800 transition active:scale-[0.98] disabled:opacity-60"
                >
                  Разгледай демо (без регистрация)
                </button>

                <div className="flex items-center gap-3">
                  <span className="h-px flex-1 bg-stone-200" />
                  <span className="text-xs font-medium text-stone-400">
                    или влез с код по имейл
                  </span>
                  <span className="h-px flex-1 bg-stone-200" />
                </div>

                <form onSubmit={submitEmail} className="flex flex-col gap-4">
                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-stone-700">
                    Ел. поща
                  </span>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    inputMode="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ivan@example.com"
                    className="rounded-2xl border border-stone-200 bg-white px-4 py-3.5 text-base outline-none transition focus:border-forest-500 focus:ring-2 focus:ring-forest-500/20"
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
                  {busy ? 'Изпращане...' : 'Изпрати код'}
                </button>

                <p className="text-center text-xs leading-relaxed text-stone-500">
                  Нямате акаунт? Ще бъде създаден автоматично при първия вход.
                </p>
                </form>
              </div>
            ) : (
              <form onSubmit={submitCode} className="flex flex-col gap-4">
                <div className="flex items-center gap-3 rounded-2xl bg-forest-50 p-4">
                  <MailCheck className="h-5 w-5 shrink-0 text-forest-700" />
                  <p className="text-sm leading-relaxed text-stone-700">
                    Изпратихме код на{' '}
                    <span className="font-semibold">{email}</span>. Въведете го
                    по-долу.
                  </p>
                </div>

                <label className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium text-stone-700">
                    Код от имейла
                  </span>
                  <input
                    ref={codeRef}
                    type="text"
                    required
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]*"
                    maxLength={MAX_CODE}
                    value={code}
                    onChange={(e) => onCodeChange(e.target.value)}
                    placeholder={'•'.repeat(MIN_CODE)}
                    className="rounded-2xl border border-stone-200 bg-white px-4 py-3.5 text-center text-2xl font-semibold tracking-[0.3em] outline-none transition focus:border-forest-500 focus:ring-2 focus:ring-forest-500/20"
                  />
                </label>

                {error && (
                  <p className="rounded-2xl bg-red-50 border border-red-100 px-4 py-3 text-sm text-red-700">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={busy || code.length < MIN_CODE}
                  className="rounded-2xl bg-forest-700 py-4 text-base font-semibold text-white shadow-lg transition active:scale-[0.98] disabled:opacity-60"
                >
                  {busy ? 'Проверка...' : 'Вход'}
                </button>

                {resent && (
                  <p className="text-center text-sm text-forest-700">
                    Изпратихме нов код.
                  </p>
                )}

                <button
                  type="button"
                  onClick={resend}
                  disabled={waitLeft > 0 || busy}
                  className="rounded-2xl py-2.5 text-sm font-medium text-stone-500 transition active:scale-[0.98] disabled:opacity-50"
                >
                  {waitLeft > 0
                    ? `Изпрати нов код (след ${waitLeft} сек.)`
                    : 'Изпрати нов код'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setStep('email');
                    setError(null);
                    setCode('');
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-2xl py-2.5 text-sm font-medium text-stone-500"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Друга ел. поща
                </button>
              </form>
            )}
          </div>

          <div className="mt-6 flex items-center justify-center gap-4 text-xs text-forest-300">
            <a href="/privacy" className="underline transition hover:text-cream-100">
              Политика за поверителност
            </a>
            <span className="text-forest-700">·</span>
            <a href="/terms" className="underline transition hover:text-cream-100">
              Условия за ползване
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
