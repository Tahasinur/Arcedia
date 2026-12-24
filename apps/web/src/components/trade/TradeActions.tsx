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

  const run = async (action: 'deliver' | 'request-changes' | 'approve') => {
    setBusy(true);
    setError('');
    try {
      await call(`/api/bff/trades/${tradeId}/${action}`, {
        body: message.trim() ? { message } : {},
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
          <button type="button" className="btn-accent" onClick={() => setMode('approve')}>
            {t('approve')}
          </button>
          {can('request_changes') && (
            <button type="button" className="btn-outline" onClick={() => setMode('changes')}>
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
            <button type="button" className="btn-outline" onClick={() => setMode(null)}>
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
            <button className="btn-primary" disabled={busy || !message.trim()}>
              {t('changesSend')}
            </button>
            <button type="button" className="btn-outline" onClick={() => setMode(null)}>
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
