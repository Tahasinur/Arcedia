'use client';

import { Compass, Home, Package, ShoppingCart, User } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';

/** Persistent thumb-zone bottom navigation bar on mobile (<md). */
export function MobileBottomNav({ signedIn }: { signedIn: boolean }) {
  const t = useTranslations('nav');
  const pathname = usePathname();

  const items = [
    { href: '/', label: t('home'), icon: Home, match: (p: string) => p === '/' },
    {
      href: '/search',
      label: t('browse'),
      icon: Compass,
      match: (p: string) => p.startsWith('/search'),
    },
    {
      href: '/cart',
      label: t('cart'),
      icon: ShoppingCart,
      match: (p: string) => p.startsWith('/cart'),
    },
    {
      href: signedIn ? '/account/orders' : '/login?next=/account/orders',
      label: t('trades'),
      icon: Package,
      match: (p: string) => p.startsWith('/account/orders') || p.startsWith('/trades'),
    },
    {
      href: signedIn ? '/account' : '/login',
      label: signedIn ? t('account') : t('login'),
      icon: User,
      match: (p: string) => p === '/account' || p.startsWith('/login') || p.startsWith('/seller'),
    },
  ] as const;

  return (
    <nav
      aria-label={t('mobileNav')}
      className="fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-white/95 backdrop-blur md:hidden"
    >
      <ul className="grid h-14 grid-cols-5">
        {items.map(({ href, label, icon: Icon, match }) => {
          const active = match(pathname);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`flex h-14 flex-col items-center justify-center gap-0.5 px-1 py-1 text-[11px] font-medium ${
                  active ? 'text-accent-700' : 'text-stone-600 hover:text-ink'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span className="truncate">{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
