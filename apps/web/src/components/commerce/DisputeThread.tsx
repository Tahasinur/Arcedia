'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { call } from '@/lib/client';
import { money } from '@/lib/format';
import type { DisputeView } from '@/lib/types';
import { ConfirmButton } from '../ui/ConfirmButton';
import { Spinner } from '../ui/Spinner';

export function DisputeThread({ dispute }: { dispute: DisputeView }) {
  const t = useTranslations('disputes');
  const locale = useLocale();
  const router = useRouter();
  const [text, setText] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fmt = (n: number) => money(n, dispute.currency, locale);

  const act = async (path: string, body: unknown) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await call(`/api/bff${path}`, { body });
      setText('');
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const closed = dispute.status === 'resolved';
  return (
    <div className="space-y-4">
      <ul className="space-y-3">
        {dispute.messages?.map((m) => (
          <li
            key={m.id}
            className={`max-w-[85%] rounded-2xl p-3 text-sm ${m.authorRole === dispute.viewerRole ? 'ml-auto bg-ink text-white' : m.authorRole === 'system' || m.authorRole === 'admin' ? 'mx-auto bg-sky-50 text-sky-900' : 'bg-white ring-1 ring-stone-200'}`}
          >
            <p className="mb-1 text-[11px] font-semibold opacity-70">
              {t(`roles.${m.authorRole}` as 'roles.buyer')}
            </p>
            {m.text}
          </li>
        ))}
      </ul>
      {!closed && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) void act(`/disputes/${dispute.id}/messages`, { text });
          }}
        >
          <label htmlFor="dispute-message" className="sr-only">
            {t('message')}
          </label>
          <input
            id="dispute-message"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t('message')}
            className="field"
          />
          <button disabled={busy || !text.trim()} className="btn-primary min-h-[44px]">
            {busy && <Spinner className="h-4 w-4" />}
            {t('send')}
          </button>
        </form>
      )}
      <div className="flex flex-wrap gap-2">
        {dispute.viewerRole === 'buyer' && ['open', 'seller_rejected'].includes(dispute.status) && (
          <ConfirmButton
            label={t('escalate')}
            confirmLabel={t('confirmAction')}
            disabled={busy}
            className="btn-outline min-h-[44px]"
            confirmClassName="btn-primary min-h-[44px]"
            onConfirm={() => act(`/disputes/${dispute.id}/escalate`, {})}
          />
        )}
        {dispute.viewerRole === 'seller' && dispute.status === 'open' && (
          <>
            <ConfirmButton
              label={`${t('accept')} (${fmt(dispute.requestedAmount)})`}
              confirmLabel={t('confirmAction')}
              disabled={busy}
              className="btn-accent min-h-[44px]"
              confirmClassName="btn bg-rose-700 min-h-[44px] text-white hover:bg-rose-800"
              onConfirm={() => act(`/disputes/${dispute.id}/respond`, { action: 'accept', text })}
            />
            <ConfirmButton
              label={t('reject')}
              confirmLabel={t('confirmAction')}
              disabled={busy}
              className="btn-outline min-h-[44px]"
              confirmClassName="btn-primary min-h-[44px]"
              onConfirm={() => act(`/disputes/${dispute.id}/respond`, { action: 'reject', text })}
            />
          </>
        )}
        {dispute.viewerRole === 'admin' && !closed && (
          <div className="flex flex-wrap items-center gap-2">
            <ConfirmButton
              label={t('resolution.refund')}
              confirmLabel={t('confirmAction')}
              disabled={busy}
              className="btn-accent min-h-[44px]"
              confirmClassName="btn bg-rose-700 min-h-[44px] text-white hover:bg-rose-800"
              onConfirm={() =>
                act(`/admin/disputes/${dispute.id}/resolve`, { resolution: 'refund', text })
              }
            />
            <label htmlFor="dispute-partial-amount" className="sr-only">
              {t('amountLabel')}
            </label>
            <input
              id="dispute-partial-amount"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              type="number"
              min="0.01"
              step="0.01"
              placeholder={dispute.currency === 'BDT' ? '৳' : '$'}
              className="field w-32"
            />
            <ConfirmButton
              label={t('resolution.partial_refund')}
              confirmLabel={t('confirmAction')}
              disabled={busy}
              className="btn-outline min-h-[44px]"
              confirmClassName="btn bg-rose-700 min-h-[44px] text-white hover:bg-rose-800"
              onConfirm={() => {
                const parsed = Number(amount);
                const minor = Math.round(parsed * 100);
                if (!Number.isFinite(parsed) || minor <= 0) {
                  setError(t('invalidAmount'));
                  return;
                }
                return act(`/admin/disputes/${dispute.id}/resolve`, {
                  resolution: 'partial_refund',
                  amount: minor,
                  text,
                });
              }}
            />
            <ConfirmButton
              label={t('resolution.rejected')}
              confirmLabel={t('confirmAction')}
              disabled={busy}
              className="btn-outline min-h-[44px]"
              confirmClassName="btn-primary min-h-[44px]"
              onConfirm={() =>
                act(`/admin/disputes/${dispute.id}/resolve`, { resolution: 'rejected', text })
              }
            />
          </div>
        )}
      </div>
      {error && (
        <p className="text-sm text-rose-600" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
