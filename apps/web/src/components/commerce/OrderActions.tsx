'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { call } from '@/lib/client';
import { toast } from '@/lib/toast';
import { ConfirmButton } from '../ui/ConfirmButton';
import { Spinner } from '../ui/Spinner';

export function CancelOrderButton({ orderId }: { orderId: string }) {
  const t = useTranslations('orders');
  const router = useRouter();
  return (
    <ConfirmButton
      label={t('cancel')}
      confirmLabel={t('confirmCancel')}
      className="btn-outline min-h-[44px]"
      confirmClassName="btn min-h-[44px] bg-rose-700 text-white hover:bg-rose-800"
      onConfirm={async () => {
        try {
          await call(`/api/bff/orders/${orderId}/cancel`, { method: 'POST' });
          router.refresh();
        } catch (err) {
          toast.error((err as Error).message);
        }
      }}
    />
  );
}

const REASONS = [
  'not_received',
  'late',
  'not_as_described',
  'files_broken',
  'copied_work',
] as const;

export function DisputeForm({ tradeId }: { tradeId: string }) {
  const t = useTranslations('orders');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-[36px] items-center py-1 text-sm font-semibold text-rose-700 hover:underline"
      >
        {t('openDispute')}
      </button>
    );
  }
  return (
    <form
      className="space-y-3 rounded-2xl bg-rose-50/50 p-4 ring-1 ring-rose-100"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const form = Object.fromEntries(new FormData(e.currentTarget));
        setBusy(true);
        setError('');
        try {
          const dispute = await call<{ id: string }>('/api/bff/disputes', {
            body: {
              tradeId,
              reason: form.reason,
              description: form.description,
              ...(form.amount ? { amount: Math.round(Number(form.amount) * 100) } : {}),
            },
          });
          router.push(`/account/disputes/${dispute.id}`);
        } catch (err) {
          setError((err as Error).message);
          setBusy(false);
        }
      }}
    >
      <p className="font-semibold">{t('dispute')}</p>
      <div>
        <label className="label" htmlFor="reason">
          {t('reason')}
        </label>
        <select id="reason" name="reason" className="field">
          {REASONS.map((r) => (
            <option key={r} value={r}>
              {t(`reasons.${r}`)}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="description">
          {t('describe')}
        </label>
        <textarea
          id="description"
          name="description"
          required
          minLength={10}
          rows={3}
          className="field"
        />
      </div>
      <div>
        <label className="label" htmlFor="amount">
          {t('amount')}
        </label>
        <input id="amount" name="amount" type="number" min="1" step="0.01" className="field" />
      </div>
      {error && (
        <p className="text-sm text-rose-600" role="alert">
          {error}
        </p>
      )}
      <button disabled={busy} className="btn-primary min-h-[44px]">
        {busy && <Spinner />}
        {t('submitDispute')}
      </button>
    </form>
  );
}

export function PayNowLink({ orderId }: { orderId: string }) {
  const t = useTranslations('orders');
  return (
    <Link href={`/pay/${orderId}`} className="btn-accent min-h-[44px]">
      {t('payNow')}
    </Link>
  );
}
