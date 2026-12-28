'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { call } from '@/lib/client';
import { Spinner } from '@/components/ui/Spinner';

/** Seller's public answer to a review (one per review). */
export function ReviewReply({ reviewId }: { reviewId: string }) {
  const t = useTranslations('reviews');
  const tc = useTranslations('common');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-[36px] items-center text-sm font-semibold text-accent-600 hover:underline"
      >
        {t('reply')}
      </button>
    );
  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError('');
        try {
          await call(`/api/bff/reviews/${reviewId}/reply`, { body: { text } });
          setText('');
          setOpen(false);
          router.refresh();
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <textarea
        required
        minLength={2}
        maxLength={2000}
        rows={2}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={t('replyPlaceholder')}
        aria-label={t('reply')}
        className="field"
      />
      {error && (
        <p className="text-sm text-rose-600" role="alert">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className="btn-primary px-4 py-1.5 text-sm">
          {busy && <Spinner />}
          {t('publishReply')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setOpen(false);
            setError('');
          }}
          className="btn-outline px-4 py-1.5 text-sm"
        >
          {tc('cancel')}
        </button>
      </div>
    </form>
  );
}
