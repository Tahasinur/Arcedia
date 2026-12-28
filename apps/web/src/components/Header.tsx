import { Heart, ShoppingCart } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { api, currency, session } from '@/lib/api';
import type { Category } from '@/lib/types';
import { AccountMenu } from './AccountMenu';
import { NotificationBell } from './NotificationBell';
import { CurrencySwitch, LanguageSwitch } from './Preferences';
import { SearchBox } from './SearchBox';

export async function Header() {
  const t = await getTranslations('nav');
  const locale = (await getLocale()) as 'es' | 'en';
  const [user, cur, categories, cart] = await Promise.all([
    session(),
    currency(),
    api<Category[]>('/categories', { auth: false, revalidate: 300 }).catch(() => [] as Category[]),
    api<{ count: number }>('/cart/count').catch(() => ({ count: 0 })),
  ]);
  const unread = user
    ? await api<{ count: number }>('/notifications/unread').catch(() => ({ count: 0 }))
    : { count: 0 };

  return (
    <header className="sticky top-0 z-30 bg-night text-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-3 gap-y-2.5 px-4 py-3 md:flex-nowrap md:gap-4">
        <Link
          href="/"
          aria-label="Arcedia"
          className="flex shrink-0 items-center gap-2 font-display text-2xl"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/star.webp" alt="" className="h-10 w-auto" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/wordmark.webp" alt="Arcedia" className="hidden h-9 w-auto md:block" />
        </Link>
        <div className="order-last w-full min-w-0 basis-full md:order-none md:w-auto md:basis-auto md:flex-1">
          <SearchBox />
        </div>
        <nav aria-label={t('accountNav')} className="flex shrink-0 items-center gap-2">
          <div className="hidden items-center gap-2 md:flex">
            <CurrencySwitch current={cur} />
            <LanguageSwitch />
          </div>
          <Link
            href="/cart"
            className="relative grid min-h-[44px] min-w-[44px] place-items-center rounded-lg hover:bg-white/15"
            aria-label={t('cart')}
          >
            <ShoppingCart className="h-5 w-5" />
            {cart.count > 0 && (
              <span
                key={cart.count}
                className="absolute top-0.5 right-0.5 grid h-5 min-w-5 animate-pop place-items-center rounded-full bg-gold px-1 text-[11px] font-bold text-ink"
              >
                {cart.count}
              </span>
            )}
          </Link>
          {user && (
            <>
              <Link
                href="/wishlist"
                className="hidden min-h-[44px] min-w-[44px] place-items-center rounded-lg hover:bg-white/15 sm:grid"
                aria-label={t('wishlist')}
              >
                <Heart className="h-5 w-5" />
              </Link>
              <NotificationBell initialUnread={unread.count} />
            </>
          )}
          {user ? (
            <AccountMenu name={user.name} roles={user.roles} picture={user.picture} />
          ) : (
            <Link href="/login" className="btn-accent min-h-[44px] px-4 py-2">
              {t('login')}
            </Link>
          )}
        </nav>
      </div>
      <div className="bg-night-soft">
        <nav
          aria-label={t('categoriesNav')}
          className="mx-auto flex max-w-7xl items-center gap-5 overflow-x-auto px-4 py-1 text-sm text-stone-200 [scrollbar-width:none]"
        >
          {categories.map((c) => (
            <Link
              key={c.slug}
              href={`/search?category=${c.slug}`}
              className="inline-flex min-h-[36px] items-center whitespace-nowrap hover:text-white hover:underline hover:underline-offset-4"
            >
              {c.name[locale]}
            </Link>
          ))}
          <Link
            href="/search?type=commission"
            className="inline-flex min-h-[36px] items-center font-semibold whitespace-nowrap text-gold hover:underline hover:underline-offset-4"
          >
            {t('commissions')}
          </Link>
          <Link
            href="/sell"
            className="ml-auto inline-flex min-h-[36px] items-center whitespace-nowrap hover:text-white hover:underline hover:underline-offset-4"
          >
            {t('sell')}
          </Link>
        </nav>
      </div>
    </header>
  );
}
