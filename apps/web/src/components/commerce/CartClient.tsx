'use client';

import { Minus, Plus, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Currency } from '@arcedia/contracts';
import { Link, useRouter } from '@/i18n/navigation';
import { call } from '@/lib/client';
import { money } from '@/lib/format';
import type { CartView } from '@/lib/types';

export function CartClient({ currency, signedIn }: { currency: Currency; signedIn: boolean }) {
  const t = useTranslations('cart');
  const tc = useTranslations('common');
  const locale = useLocale();
  const router = useRouter();
  const [cart, setCart] = useState<CartView | null>(null);
  const [error, setError] = useState('');
  const [busySku, setBusySku] = useState<string | null>(null);
  const seqRef = useRef(0);

  const load = useCallback(async () => {
    const seq = ++seqRef.current;
    const data = await call<CartView>(`/api/bff/cart?currency=${currency}`);
    if (seq === seqRef.current) setCart(data);
  }, [currency]);
  useEffect(() => {
    void load().catch((e) => setError((e as Error).message));
  }, [load]);

  const update = async (sku: string, quantity: number) => {
    if (busySku) return;
    setBusySku(sku);
    setError('');
    try {
      if (quantity <= 0)
        await call(`/api/bff/cart/items/${encodeURIComponent(sku)}`, { method: 'DELETE' });
      else
        await call(`/api/bff/cart/items/${encodeURIComponent(sku)}`, {
          method: 'PATCH',
          body: { quantity },
        });
      await load();
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusySku(null);
    }
  };

  if (!cart) {
    if (error) {
      return (
        <div className="card p-6 text-center" role="alert">
          <p className="text-sm text-rose-600">{error}</p>
          <button
            type="button"
            onClick={() => {
              setError('');
              void load().catch((e) => setError((e as Error).message));
            }}
            className="btn-outline mt-4"
          >
            {tc('retry')}
          </button>
        </div>
      );
    }
    return (
      <div className="space-y-3" aria-busy>
        {[0, 1, 2].map((i) => (
          <div key={i} className="skeleton h-28 rounded-3xl" />
        ))}
      </div>
    );
  }
  if (cart.count === 0) {
    return (
      <div className="card p-10 text-center">
        <p className="text-stone-600">{t('empty')}</p>
        <Link href="/search" className="btn-primary mt-4">
          {t('keepShopping')}
        </Link>
      </div>
    );
  }
  const fmt = (n: number) => money(n, cart.currency, locale);
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
      <div className="min-w-0 space-y-4">
        {cart.unavailable.length > 0 && (
          <p className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-800 ring-1 ring-amber-200">
            {t('unavailable')}
          </p>
        )}
        {cart.stores.map((store) => (
          <section key={store.storeId} className="card p-4 sm:p-5">
            <p className="mb-3 text-sm font-semibold text-stone-500">
              {t('soldBy', { store: store.storeName })}
            </p>
            <ul className="divide-y divide-stone-100">
              {store.lines.map((line) => (
                <li key={line.sku} className="flex flex-col gap-3 py-3 sm:flex-row sm:gap-4">
                  <div className="flex min-w-0 flex-1 gap-3 sm:gap-4">
                    <div className="pixel-corners h-16 w-20 shrink-0 bg-stone-100 sm:h-18 sm:w-24">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {line.image && (
                        <img src={line.image} alt="" className="h-full w-full object-cover" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="line-clamp-2 min-w-0 font-medium">{line.title}</p>
                        <p className="shrink-0 font-semibold whitespace-nowrap sm:hidden">
                          {fmt(line.total)}
                        </p>
                      </div>
                      {Object.keys(line.options).length > 0 && (
                        <p className="text-xs text-stone-500">
                          {Object.entries(line.options)
                            .map(([k, v]) => `${k}: ${v}`)
                            .join(', ')}
                        </p>
                      )}
                      {!line.available && (
                        <p className="text-xs text-rose-600">{t('left', { count: line.stock })}</p>
                      )}
                      <div className="mt-2 flex flex-wrap items-center gap-3">
                        {line.listingType === 'commission' ? (
                          <span className="text-xs text-stone-500">{t('commission')}</span>
                        ) : (
                          <div className="flex items-center rounded-lg border border-stone-300 bg-white">
                            <button
                              type="button"
                              aria-label={t('decreaseQuantity')}
                              disabled={busySku !== null}
                              className="grid min-h-[44px] min-w-[44px] place-items-center disabled:opacity-40"
                              onClick={() => update(line.sku, line.quantity - 1)}
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-6 text-center text-sm font-semibold">
                              {line.quantity}
                            </span>
                            <button
                              type="button"
                              aria-label={t('increaseQuantity')}
                              disabled={busySku !== null}
                              className="grid min-h-[44px] min-w-[44px] place-items-center disabled:opacity-40"
                              onClick={() => update(line.sku, line.quantity + 1)}
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                        <button
                          type="button"
                          disabled={busySku !== null}
                          onClick={() => update(line.sku, 0)}
                          className="inline-flex min-h-[44px] items-center gap-1 rounded-md px-2 text-xs text-stone-500 hover:text-rose-600 disabled:opacity-40 sm:min-h-[36px]"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> {t('remove')}
                        </button>
                      </div>
                    </div>
                  </div>
                  <p className="hidden shrink-0 font-semibold whitespace-nowrap sm:block">
                    {fmt(line.total)}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <aside className="card h-fit min-w-0 space-y-3 p-5 lg:sticky lg:top-28">
        <div className="flex justify-between text-lg font-semibold">
          <span>{t('subtotal')}</span>
          <span>{fmt(cart.subtotal)}</span>
        </div>
        <p className="text-sm text-stone-500">{t('protected')}</p>
        {error && (
          <p className="text-sm text-rose-600" role="alert">
            {error}
          </p>
        )}
        <Link
          href={signedIn ? '/checkout' : '/login?next=/checkout'}
          className="btn-accent w-full py-3"
        >
          {t('checkout')}
        </Link>
      </aside>
    </div>
  );
}
