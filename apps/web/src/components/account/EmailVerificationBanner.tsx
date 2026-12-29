'use client';

import { MailCheck, ShieldAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Spinner } from '@/components/ui/Spinner';
import { useRouter } from '@/i18n/navigation';
import { call } from '@/lib/client';
import { toast } from '@/lib/toast';

/** Inline email OTP verification panel (BIZ-09) required before checkout, store creation, or reviewing. */
export function EmailVerificationBanner({ verified }: { verified: boolean }) {
  const t = useTranslations('account');
  const router = useRouter();
  const [sent, setSent] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (verified) {
    return (
      <p className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
        <MailCheck className="h-4 w-4" /> {t('emailVerifiedBadge')}
      </p>
    );
  }

  const requestCode = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await call<{ sent: boolean; devCode?: string }>(
        '/api/bff/auth/verify-email/request',
        { body: {} },
      );
      setSent(true);
      if (res.devCode) setDevCode(res.devCode);
      toast.success(t('verifyCodeSent'));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !code.trim()) return;
    setBusy(true);
    setError('');
    try {
      await call('/api/bff/auth/verify-email/confirm', { body: { code: code.trim() } });
      toast.success(t('emailVerifiedDone'));
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-800" />
          <div>
            <p className="font-semibold text-amber-950">{t('verifyEmailHeading')}</p>
            <p className="text-amber-900">{t('verifyEmailHelp')}</p>
          </div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void requestCode()}
          className="btn-outline min-h-[40px] bg-white text-xs"
        >
          {busy && <Spinner />}
          {sent ? t('resendVerifyCode') : t('sendVerifyCode')}
        </button>
      </div>
      {devCode && (
        <p className="rounded-lg bg-white/80 px-3 py-1.5 font-mono text-xs text-stone-700">
          {t('devVerifyHint', { code: devCode })}
        </p>
      )}
      {sent && (
        <form onSubmit={confirm} className="flex flex-wrap items-center gap-2">
          <label htmlFor="email-otp" className="sr-only">
            {t('verifyCodeLabel')}
          </label>
          <input
            id="email-otp"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            inputMode="numeric"
            pattern="\d{6}"
            maxLength={6}
            required
            placeholder="123456"
            className="field w-36 bg-white font-mono text-base sm:text-sm"
          />
          <button disabled={busy} className="btn-accent min-h-[44px]">
            {t('confirmVerifyCode')}
          </button>
        </form>
      )}
      {error && (
        <p className="text-rose-700" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
