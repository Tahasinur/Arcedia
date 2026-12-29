'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { call } from '@/lib/client';
import { Spinner } from '../ui/Spinner';

export function PasswordForm({ totpEnabled = false }: { totpEnabled?: boolean }) {
  const t = useTranslations('account');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  return (
    <form
      className={
        totpEnabled
          ? 'grid gap-3 sm:grid-cols-2 sm:items-end'
          : 'grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end'
      }
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const form = e.currentTarget;
        const data = Object.fromEntries(new FormData(form));
        if (!data.totpCode) delete data.totpCode;
        setBusy(true);
        setStatus('');
        setError('');
        try {
          await call('/api/bff/users/me/password', { body: data });
          form.reset();
          setStatus(t('passwordChanged'));
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div>
        <label className="label" htmlFor="currentPassword">
          {t('currentPassword')}
        </label>
        <input
          id="currentPassword"
          name="currentPassword"
          type="password"
          required
          minLength={8}
          maxLength={200}
          autoComplete="current-password"
          className="field"
        />
      </div>
      <div>
        <label className="label" htmlFor="newPassword">
          {t('newPassword')}
        </label>
        <input
          id="newPassword"
          name="newPassword"
          type="password"
          required
          minLength={8}
          maxLength={72}
          autoComplete="new-password"
          className="field"
        />
      </div>
      {totpEnabled && (
        <div>
          <label className="label" htmlFor="passwordTotpCode">
            {t('twoFactor')}
          </label>
          <input
            id="passwordTotpCode"
            name="totpCode"
            required
            inputMode="numeric"
            maxLength={6}
            placeholder="123456"
            className="field"
          />
        </div>
      )}
      <button disabled={busy} className="btn-outline min-h-[44px]">
        {busy && <Spinner />}
        {t('changePassword')}
      </button>
      {status && (
        <p className="text-sm text-emerald-700 sm:col-span-full" role="status">
          {status}
        </p>
      )}
      {error && (
        <p className="text-sm text-rose-600 sm:col-span-full" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
