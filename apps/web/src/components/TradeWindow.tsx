import { Check, Lock } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { money } from '@/lib/format';
import type { ProductSummary } from '@/lib/types';
import { CoverImage } from './CoverImage';

/**
 * The two-sided trade window players know from online games, showing a real listing: the
 * payment on one side, the work on the other, and the seal that holds the money until delivery.
 */
export async function TradeWindow({ product }: { product: ProductSummary }) {
  const t = await getTranslations('home.trade');
  const locale = await getLocale();
  const slot = 'flex flex-col gap-2 bg-night p-3 sm:p-4';
  return (
    <figure className="pixel-corners bg-ink p-1.5 [--step:6px]" aria-label={t('label')}>
      <div className="pixel-corners bg-[#3a2f7a] p-3 [--step:6px] sm:p-4">
        <div className="grid grid-cols-[2fr_3fr] gap-2 sm:gap-3">
          <div className={slot}>
            <p className="text-sm text-stone-200">{t('you')}</p>
            <div className="grid flex-1 motion-safe:animate-[drop-in_0.5s_0.3s_cubic-bezier(0.3,1.4,0.6,1)_both] place-items-center py-3 text-center">
              <div>
                <p className="text-2xl font-bold text-gold sm:text-3xl">
                  {money(product.price, product.currency, locale)}
                </p>
                <p className="mt-1 flex items-center justify-center gap-1.5 text-xs text-stone-200">
                  <Check className="h-4 w-4 shrink-0 text-emerald-300" /> {t('held')}
                </p>
              </div>
            </div>
          </div>
          <Link href={`/p/${product.slug}`} className={`${slot} group`}>
            <p className="text-sm text-stone-200">{t('creator')}</p>
            <div className="pixel-corners relative aspect-4/3 bg-ink">
              {product.image && (
                <CoverImage
                  src={product.image}
                  alt=""
                  sizes="(min-width: 1024px) 20rem, 55vw"
                  priority
                />
              )}
            </div>
            <p className="font-medium text-white group-hover:underline">{product.title}</p>
          </Link>
        </div>
        <div className="relative mt-2 overflow-hidden bg-gold sm:mt-3">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 origin-left bg-white/25 motion-safe:animate-[seal_0.5s_0.15s_ease-out_both]"
          />
          <p className="relative flex items-center justify-center gap-2 px-3 py-2.5 text-center text-sm font-semibold text-ink">
            <Lock className="h-4 w-4 shrink-0" /> {t('status')}
          </p>
        </div>
        <figcaption className="mt-3 text-center text-sm text-stone-200">
          {t('after', { store: product.store.name })}
        </figcaption>
      </div>
    </figure>
  );
}
