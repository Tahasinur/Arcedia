'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { DisputeForm } from '@/components/commerce/OrderActions';
import { useRouter } from '@/i18n/navigation';
import { call } from '@/lib/client';
import type { TradeAction } from '@/lib/types';

export function TradeActions({
  tradeId,
  allowed,
  revisionsLeft,
}: {
  tradeId: string;
  allowed: TradeAction[];
  revisionsLeft: number;
}) {
  const t = useTranslations('trade.actions');
  const router = useRouter();
  const [message, setMessage] = useState('');
  const [mode, setMode] = useState<'approve' | 'changes' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (action: 'accept' | 'decline' | 'deliver' | 'request-changes' | 'approve') => {
    setBusy(true);
    setError('');
    try {
      const payload =
        action === 'approve' || action === 'accept'
          ? message.trim()
            ? { message }
            : {}
          : message.trim()
            ? { message }
            : {};
      await call(`/api/bff/trades/${tradeId}/${action}`, {
        body: payload,
      });
      setMessage('');
      setMode(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      // Also after an error: the other side or a deadline may have been first.
      router.refresh();
    }
  };

  const switchMode = (next: 'approve' | 'changes' | null) => {
    setMessage('');
    setError('');
    setMode(next);
  };

  const messageField = (label: string) => (
    <div>
      <label className="label" htmlFor="trade-message">
        {label}
      </label>
      <textarea
        id="trade-message"
        required
        rows={3}
        maxLength={2000}
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        className="field"
      />
    </div>
  );
  const can = (action: TradeAction) => allowed.includes(action);

  return (
    <div className="space-y-4">
      {can('accept_commission') && (
        <div className="space-y-3 rounded-lg bg-stone-50 p-4">
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className="btn-accent"
              disabled={busy}
              onClick={() => void run('accept')}
            >
              {t('acceptCommission')}
            </button>
          </div>
          {can('decline_commission') && (
            <form
              className="space-y-2 border-t border-stone-200 pt-3"
              onSubmit={(e) => {
                e.preventDefault();
                void run('decline');
              }}
            >
              {messageField(t('declineReason'))}
              <button className="btn-outline text-rose-700" disabled={busy || !message.trim()}>
                {t('declineCommission')}
              </button>
            </form>
          )}
        </div>
      )}

      {can('deliver') && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run('deliver');
          }}
        >
          {messageField(t('deliverMessage'))}
          <button className="btn-accent" disabled={busy || !message.trim()}>
            {t('deliver')}
          </button>
        </form>
      )}

      {can('approve') && mode === null && (
        <div className="flex flex-wrap gap-3">
          <button type="button" className="btn-accent" onClick={() => switchMode('approve')}>
            {t('approve')}
          </button>
          {can('request_changes') && (
            <button type="button" className="btn-outline" onClick={() => switchMode('changes')}>
              {t('changes', { count: revisionsLeft })}
            </button>
          )}
        </div>
      )}
      {can('approve') && mode === 'approve' && (
        <div className="space-y-3 rounded-lg bg-stone-50 p-4">
          <p className="text-sm font-medium">{t('approveConfirm')}</p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className="btn-accent"
              disabled={busy}
              onClick={() => run('approve')}
            >
              {t('approveNow')}
            </button>
            <button type="button" className="btn-outline" onClick={() => switchMode(null)}>
              {t('back')}
            </button>
          </div>
        </div>
      )}
      {can('request_changes') && mode === 'changes' && (
        <form
          className="space-y-3 rounded-lg bg-stone-50 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run('request-changes');
          }}
        >
          {messageField(t('changesMessage'))}
          <div className="flex flex-wrap gap-3">
            <button type="submit" className="btn-primary" disabled={busy || !message.trim()}>
              {t('changesSend')}
            </button>
            <button type="button" className="btn-outline" onClick={() => switchMode(null)}>
              {t('back')}
            </button>
          </div>
        </form>
      )}

      {can('dispute') && <DisputeForm tradeId={tradeId} />}
      {error && (
        <p role="alert" className="text-sm text-rose-600">
          {error}
        </p>
      )}
    </div>
  );
}
