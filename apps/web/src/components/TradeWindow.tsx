import { Check, Lock } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { money } from '@/lib/format';
import type { ProductSummary } from '@/lib/types';
import { CoverImage } from './CoverImage';

/**
 * SafeTrade escrow showcase harmonized to the quiet neutral + single violet accent palette.
 */
export async function TradeWindow({ product }: { product: ProductSummary }) {
  const t = await getTranslations('home.trade');
  const locale = await getLocale();
  const slot = 'flex flex-col gap-2 rounded-lg border border-white/10 bg-night p-3 sm:p-4';
  return (
    <figure
      className="rounded-xl border border-white/10 bg-night-soft p-3 sm:p-4"
      aria-label={t('label')}
    >
      <div className="grid grid-cols-[2fr_3fr] gap-2 sm:gap-3">
        <div className={slot}>
          <p className="text-sm text-stone-400">{t('you')}</p>
          <div className="grid flex-1 motion-safe:animate-[drop-in_0.5s_0.3s_cubic-bezier(0.3,1.4,0.6,1)_both] place-items-center py-3 text-center">
            <div>
              <p className="type-title text-white">
                {money(product.price, product.currency, locale)}
              </p>
              <p className="mt-1 flex items-center justify-center gap-1.5 text-xs text-stone-300">
                <Check className="h-4 w-4 shrink-0 text-accent-500" /> {t('held')}
              </p>
            </div>
          </div>
        </div>
        <Link
          href={`/p/${product.slug}`}
          className={`${slot} group transition-colors hover:border-accent-500/60`}
        >
          <p className="text-sm text-stone-400">{t('creator')}</p>
          <div className="relative aspect-4/3 overflow-hidden rounded-md bg-ink">
            {product.image && (
              <div className="h-full w-full transition-transform duration-500 group-hover:scale-105">
                <CoverImage
                  src={product.image}
                  alt=""
                  sizes="(min-width: 1024px) 20rem, 55vw"
                  priority
                />
              </div>
            )}
          </div>
          <p className="type-body font-medium text-white group-hover:underline">{product.title}</p>
        </Link>
      </div>
      <div className="relative mt-3 overflow-hidden rounded-lg bg-accent-600">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 origin-left bg-white/15 motion-safe:animate-[seal_0.5s_0.15s_ease-out_both]"
        />
        <p className="relative flex items-center justify-center gap-2 px-3 py-2.5 text-center text-sm font-semibold text-white">
          <Lock className="h-4 w-4 shrink-0" /> {t('status')}
        </p>
      </div>
      <figcaption className="mt-3 text-center text-sm text-stone-400">
        {t('after', { store: product.store.name })}
      </figcaption>
    </figure>
  );
}
