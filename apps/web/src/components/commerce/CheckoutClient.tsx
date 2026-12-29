'use client';

import { MAX_BRIEF_LENGTH, MIN_BRIEF_LENGTH, type Currency } from '@arcedia/contracts';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { Spinner } from '@/components/ui/Spinner';
import { useRouter } from '@/i18n/navigation';
import { call } from '@/lib/client';
import { money } from '@/lib/format';
import type { CartView } from '@/lib/types';

/** Digital work needs an email, and a commission needs a brief. No postal address. */
export function CheckoutClient({ currency, email }: { currency: Currency; email: string }) {
  const t = useTranslations('checkout');
  const locale = useLocale();
  const router = useRouter();
  const [quote, setQuote] = useState<CartView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setError('');
    call<CartView>('/api/bff/checkout/quote', { body: { currency } }).then(
      (q) => {
        if (!cancelled) setQuote(q);
      },
      (e) => {
        if (!cancelled) setError((e as Error).message);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [currency]);

  const commissionLines = (quote?.stores ?? []).flatMap((s) =>
    s.lines
      .filter((l) => l.listingType === 'commission')
      .map((l) => ({ ...l, storeName: s.storeName })),
  );

  const place = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const fallbackBrief = String(form.get('brief') ?? '').trim();
    setBusy(true);
    setError('');
    try {
      // Persist per-line commission briefs (BIZ-02) so multi-creator carts stay isolated.
      for (const line of commissionLines) {
        const lineBrief = String(form.get(`brief:${line.sku}`) ?? '').trim();
        if (lineBrief) {
          await call(`/api/bff/cart/items/${encodeURIComponent(line.sku)}/brief`, {
            method: 'PATCH',
            body: { brief: lineBrief },
          });
        }
      }
      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const order = await call<{ id: string }>('/api/bff/checkout', {
        headers: { 'Idempotency-Key': idempotencyKey },
        body: {
          currency,
          delivery: { email: form.get('email'), ...(fallbackBrief && { brief: fallbackBrief }) },
        },
      });
      router.push(`/pay/${order.id}`);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const fmt = (n: number) => money(n, currency, locale);
  return (
    <form onSubmit={place} className="grid gap-8 lg:grid-cols-[1fr_380px]">
      <section className="card h-fit space-y-6 p-6">
        <h2 className="text-lg font-semibold">{t('delivery')}</h2>
        <div>
          <label className="label" htmlFor="email">
            {t('email')}
          </label>
          <input
            id="email"
            name="email"
            type="email"
            required
            maxLength={254}
            autoComplete="email"
            defaultValue={email}
            aria-describedby="email-help"
            className="field"
          />
          <p id="email-help" className="mt-1.5 text-sm text-stone-500">
            {t('emailHelp')}
          </p>
        </div>
        {quote?.needsBrief && commissionLines.length > 0 && (
          <div className="space-y-4">
            {commissionLines.map((line) => (
              <div key={line.sku}>
                <label className="label" htmlFor={`brief-${line.sku}`}>
                  {t('brief')} — {line.title} ({line.storeName})
                </label>
                <textarea
                  id={`brief-${line.sku}`}
                  name={`brief:${line.sku}`}
                  required
                  rows={5}
                  minLength={MIN_BRIEF_LENGTH}
                  maxLength={MAX_BRIEF_LENGTH}
                  defaultValue={line.brief ?? ''}
                  placeholder={t('briefPlaceholder')}
                  className="field"
                />
              </div>
            ))}
            <p className="text-sm text-stone-500">{t('briefHelp')}</p>
          </div>
        )}
      </section>

      <aside className="card h-fit space-y-4 p-6 lg:sticky lg:top-32">
        <h2 className="text-lg font-semibold">{t('summary')}</h2>
        {!quote && !error && <div className="skeleton h-24" aria-busy />}
        {quote && (
          <>
            {quote.stores.map((s) => (
              <div key={s.storeId} className="border-b border-stone-100 pb-3 text-sm">
                <p className="font-semibold">{s.storeName}</p>
                {s.lines.map((l) => (
                  <p key={l.sku} className="flex justify-between gap-4 text-stone-600">
                    <span>
                      {l.quantity > 1 && `${l.quantity} × `}
                      {l.title}
                    </span>
                    <span className="whitespace-nowrap">{fmt(l.total)}</span>
                  </p>
                ))}
              </div>
            ))}
            <p className="flex justify-between text-xl font-bold">
              <span>{t('total')}</span>
              <span>{fmt(quote.total ?? quote.subtotal)}</span>
            </p>
          </>
        )}
        {error && (
          <p className="text-sm text-rose-600" role="alert">
            {error}
          </p>
        )}
        <button disabled={!quote || busy} className="btn-accent w-full py-3">
          {busy && <Spinner />}
          {busy ? t('placing') : t('place')}
        </button>
      </aside>
    </form>
  );
}
