'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { call } from '@/lib/client';

export function PasswordForm({ totpEnabled = false }: { totpEnabled?: boolean }) {
  const t = useTranslations('account');
  const [status, setStatus] = useState('');
  return (
    <form
      className={
        totpEnabled
          ? 'grid gap-3 sm:grid-cols-2 sm:items-end'
          : 'grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end'
      }
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = Object.fromEntries(new FormData(form));
        if (!data.totpCode) delete data.totpCode;
        try {
          await call('/api/bff/users/me/password', { body: data });
          form.reset();
          setStatus(t('passwordChanged'));
        } catch (err) {
          setStatus((err as Error).message);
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
      <button className="btn-outline">{t('changePassword')}</button>
      {status && (
        <p className="text-sm text-stone-600 sm:col-span-3" role="status">
          {status}
        </p>
      )}
    </form>
  );
}
