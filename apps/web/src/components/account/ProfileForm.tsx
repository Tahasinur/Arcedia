'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { call } from '@/lib/client';
import type { CurrentUser } from '@/lib/types';
import { Spinner } from '../ui/Spinner';

export function ProfileForm({ user }: { user: CurrentUser }) {
  const t = useTranslations('account');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const form = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setStatus('');
    setError('');
    try {
      await call('/api/bff/users/me', { method: 'PATCH', body: form });
      await call('/api/prefs', { body: { currency: form.currency } });
      setStatus(t('saved'));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label className="label" htmlFor="name">
          {t('name')}
        </label>
        <input id="name" name="name" required defaultValue={user.name} className="field" />
      </div>
      <div>
        <label className="label" htmlFor="currency">
          {t('preferredCurrency')}
        </label>
        <select id="currency" name="currency" defaultValue={user.currency} className="field">
          <option value="USD">USD ($)</option>
          <option value="BDT">BDT (৳)</option>
        </select>
      </div>
      <div>
        <label className="label" htmlFor="locale">
          {t('language')}
        </label>
        <select id="locale" name="locale" defaultValue={user.locale} className="field">
          <option value="es">Español</option>
          <option value="en">English</option>
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button disabled={busy} className="btn-primary min-h-[44px]">
          {busy && <Spinner />}
          {t('save')}
        </button>
        {status && (
          <span className="text-sm text-emerald-700" role="status">
            {status}
          </span>
        )}
        {error && (
          <span className="text-sm text-rose-600" role="alert">
            {error}
          </span>
        )}
      </div>
    </form>
  );
}
