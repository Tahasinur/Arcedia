'use client';

import { ShieldAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Spinner } from '@/components/ui/Spinner';
import { call } from '@/lib/client';

/** Public/authenticated DMCA Copyright Takedown notice submission form (Phase 5 Trust & Safety). */
export function DmcaForm({ initialProductId = '' }: { initialProductId?: string }) {
  const t = useTranslations('dmca');
  const [doneId, setDoneId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const fileSha256 = String(form.get('fileSha256') ?? '').trim();
    setBusy(true);
    setError('');
    try {
      const res = await call<{ _id: string }>('/api/bff/dmca/claims', {
        body: {
          productId: String(form.get('productId') ?? '').trim(),
          claimantName: String(form.get('claimantName') ?? '').trim(),
          claimantEmail: String(form.get('claimantEmail') ?? '').trim(),
          originalWorkUrl: String(form.get('originalWorkUrl') ?? '').trim(),
          statement: String(form.get('statement') ?? '').trim(),
          signature: String(form.get('signature') ?? '').trim(),
          ...(fileSha256 ? { fileSha256 } : {}),
        },
      });
      setDoneId(res._id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (doneId) {
    return (
      <div className="card space-y-2 border-emerald-300 bg-emerald-50 p-6 text-sm">
        <p className="font-semibold text-emerald-900">{t('submittedTitle')}</p>
        <p className="text-emerald-800">{t('submittedBody', { id: doneId })}</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="card space-y-4 p-6">
      <div className="flex items-start gap-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <p>{t('notice')}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="dmca-product">
            {t('productId')}
          </label>
          <input
            id="dmca-product"
            name="productId"
            required
            defaultValue={initialProductId}
            placeholder="pixel-knight-pack"
            className="field"
          />
        </div>
        <div>
          <label className="label" htmlFor="dmca-url">
            {t('originalWorkUrl')}
          </label>
          <input
            id="dmca-url"
            name="originalWorkUrl"
            type="url"
            required
            placeholder="https://portfolio.example.com/work"
            className="field"
          />
        </div>
        <div>
          <label className="label" htmlFor="dmca-name">
            {t('claimantName')}
          </label>
          <input id="dmca-name" name="claimantName" required minLength={2} className="field" />
        </div>
        <div>
          <label className="label" htmlFor="dmca-email">
            {t('claimantEmail')}
          </label>
          <input id="dmca-email" name="claimantEmail" type="email" required className="field" />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="dmca-statement">
          {t('statement')}
        </label>
        <textarea
          id="dmca-statement"
          name="statement"
          required
          minLength={20}
          rows={4}
          className="field"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="dmca-hash">
            {t('fileSha256')}
          </label>
          <input
            id="dmca-hash"
            name="fileSha256"
            pattern="[a-fA-F0-9]{64}"
            placeholder="64-char hex (optional)"
            className="field font-mono"
          />
        </div>
        <div>
          <label className="label" htmlFor="dmca-sig">
            {t('signature')}
          </label>
          <input id="dmca-sig" name="signature" required minLength={2} className="field" />
        </div>
      </div>
      {error && (
        <p className="text-sm text-rose-700" role="alert">
          {error}
        </p>
      )}
      <button disabled={busy} className="btn-accent min-h-[44px]">
        {busy && <Spinner />}
        {t('submit')}
      </button>
    </form>
  );
}
