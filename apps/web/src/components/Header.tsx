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
    <header className="sticky top-0 z-30 border-b border-white/10 bg-night/95 text-white backdrop-blur-md">
      <div className="container-12 flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5 py-3 md:flex-nowrap md:gap-4">
        <Link
          href="/"
          aria-label="Arcedia"
          className="group flex shrink-0 items-center gap-2 font-display text-2xl transition-opacity hover:opacity-90"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/star.webp"
            alt=""
            className="h-9 w-auto transition-transform duration-300 group-hover:rotate-12"
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/wordmark.webp" alt="Arcedia" className="hidden h-8 w-auto md:block" />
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
            className="relative grid min-h-[44px] min-w-[44px] place-items-center rounded-lg transition-colors duration-150 hover:bg-white/10"
            aria-label={t('cart')}
          >
            <ShoppingCart className="h-5 w-5" />
            {cart.count > 0 && (
              <span
                key={cart.count}
                className="absolute top-0.5 right-0.5 grid h-5 min-w-5 animate-pop place-items-center rounded-full bg-accent-500 px-1 text-[11px] font-bold text-white"
              >
                {cart.count}
              </span>
            )}
          </Link>
          {user && (
            <>
              <Link
                href="/wishlist"
                className="hidden min-h-[44px] min-w-[44px] place-items-center rounded-lg transition-colors duration-150 hover:bg-white/10 sm:grid"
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
            <Link href="/login" className="btn-primary min-h-[44px] px-4 py-2">
              {t('login')}
            </Link>
          )}
        </nav>
      </div>
      <div className="border-t border-white/6 bg-night-soft/90">
        <nav
          aria-label={t('categoriesNav')}
          className="container-12 flex items-center gap-6 overflow-x-auto py-1 text-sm text-stone-300 [scrollbar-width:none]"
        >
          {categories.map((c) => (
            <Link
              key={c.slug}
              href={`/search?category=${c.slug}`}
              className="nav-link hover:text-white"
            >
              {c.name[locale]}
            </Link>
          ))}
          <Link
            href="/search?type=commission"
            className="nav-link font-semibold text-white hover:text-accent-100"
          >
            {t('commissions')}
          </Link>
          <Link href="/sell" className="nav-link ml-auto hover:text-white">
            {t('sell')}
          </Link>
        </nav>
      </div>
    </header>
  );
}
