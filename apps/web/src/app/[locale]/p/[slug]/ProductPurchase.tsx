'use client';

import { Check, ShieldCheck, ShoppingCart } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { call } from '@/lib/client';
import type { Variant } from '@/lib/types';
import { toast } from '@/lib/toast';
import { Spinner } from '@/components/ui/Spinner';

interface Props {
  productId: string;
  options: { name: string; values: string[] }[];
  variants: Variant[];
  commission: boolean;
}

/** Version picker and add to cart (the cart lives in the orders service). */
export function ProductPurchase({ productId, options, variants, commission }: Props) {
  const t = useTranslations('product');
  const router = useRouter();
  const [selected, setSelected] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      options.map((o) => [
        o.name,
        variants.find((v) => v.stock > 0)?.options[o.name] ?? o.values[0],
      ]),
    ),
  );
  const [state, setState] = useState<'idle' | 'busy' | 'added' | 'error'>('idle');
  const [error, setError] = useState('');
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    },
    [],
  );

  const variant = useMemo(
    () =>
      variants.find((v) => options.every((o) => v.options[o.name] === selected[o.name])) ??
      variants[0],
    [variants, options, selected],
  );
  const stock = variant?.stock ?? 0;
  const label = (name: string) =>
    ['size', 'color'].includes(name) ? t(`option.${name}` as 'option.size') : name;

  const add = async (goToCart: boolean) => {
    if (!variant || state === 'busy') return;
    setState('busy');
    setError('');
    try {
      await call('/api/bff/cart/items', {
        body: { productId, sku: variant.sku, quantity: 1 },
      });
      setState('added');
      if (!goToCart) toast.success(t('addedToast'));
      router.refresh();
      if (goToCart) router.push('/cart');
      else {
        if (resetTimer.current) clearTimeout(resetTimer.current);
        resetTimer.current = setTimeout(() => setState('idle'), 2000);
      }
    } catch (err) {
      setError((err as Error).message || 'Error');
      setState('error');
    }
  };

  return (
    <div className="space-y-5">
      {options.map((option) => (
        <fieldset key={option.name}>
          <legend className="mb-2 text-sm font-medium">
            {t('chooseOption', { name: label(option.name) })}
          </legend>
          <div className="flex flex-wrap gap-2">
            {option.values.map((value) => {
              const available = variants.some(
                (v) => v.options[option.name] === value && v.stock > 0,
              );
              const active = selected[option.name] === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={active}
                  disabled={!available}
                  onClick={() => setSelected((s) => ({ ...s, [option.name]: value }))}
                  className={`min-h-[44px] min-w-12 rounded-xl border px-3 py-2 text-sm font-medium transition active:scale-95 ${
                    active
                      ? 'border-ink bg-ink text-white shadow-md'
                      : 'border-stone-300 bg-white hover:border-ink'
                  } disabled:cursor-not-allowed disabled:opacity-40 disabled:line-through`}
                >
                  {value}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}

      <p className={`text-sm font-medium ${stock === 0 ? 'text-rose-700' : 'text-stone-600'}`}>
        {stock === 0
          ? t(commission ? 'noSlots' : 'outOfStock')
          : t(commission ? 'slots' : 'inStock', { count: stock })}
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={stock === 0 || state === 'busy'}
          onClick={() => add(false)}
          className={`btn-outline min-h-[44px] flex-1 py-3 ${state === 'added' ? '!text-emerald-700' : ''}`}
        >
          {state === 'busy' ? (
            <Spinner />
          ) : state === 'added' ? (
            <Check className="h-4 w-4 animate-pop" />
          ) : (
            <ShoppingCart className="h-4 w-4" />
          )}
          {state === 'added' ? t('added') : t('addToCart')}
        </button>
        <button
          type="button"
          disabled={stock === 0 || state === 'busy'}
          onClick={() => add(true)}
          className="btn-accent min-h-[44px] flex-1 py-3"
        >
          {t(commission ? 'orderNow' : 'buyNow')}
        </button>
      </div>
      <p className="flex items-start gap-2 text-sm text-stone-600">
        <ShieldCheck className="h-5 w-5 shrink-0 text-teal" /> {t('protected')}
      </p>
      {state === 'error' && (
        <p className="animate-shake text-sm text-rose-600" role="alert">
          {error}
        </p>
      )}
      <div className="fixed right-0 bottom-14 left-0 z-30 flex items-center gap-2 border-t border-stone-200 bg-white/95 px-4 py-2.5 shadow-lg backdrop-blur md:hidden">
        <button
          type="button"
          disabled={stock === 0 || state === 'busy'}
          onClick={() => add(false)}
          className={`btn-outline min-h-[44px] flex-1 py-2.5 text-sm ${state === 'added' ? '!text-emerald-700' : ''}`}
        >
          {state === 'busy' ? (
            <Spinner />
          ) : state === 'added' ? (
            <Check className="h-4 w-4" />
          ) : (
            <ShoppingCart className="h-4 w-4" />
          )}
          {state === 'added' ? t('added') : t('addToCart')}
        </button>
        <button
          type="button"
          disabled={stock === 0 || state === 'busy'}
          onClick={() => add(true)}
          className="btn-accent min-h-[44px] flex-1 py-2.5 text-sm"
        >
          {t(commission ? 'orderNow' : 'buyNow')}
        </button>
      </div>
    </div>
  );
}
