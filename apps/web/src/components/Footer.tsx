import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { currency } from '@/lib/api';
import { CurrencySwitch, LanguageSwitch } from './Preferences';

export async function Footer() {
  const t = await getTranslations('footer');
  return (
    <footer className="mt-20 border-t border-white/10 bg-night text-stone-300">
      <div className="container-12 grid-12 items-center py-10 text-sm">
        <div className="col-span-4 sm:col-span-4 lg:col-span-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="Arcedia" width={197} height={140} className="h-28 w-auto" />
          <p className="type-body mt-2 max-w-md text-stone-400">{t('tagline')}</p>
        </div>
        {/* The header has no room for these on phones. */}
        <div className="col-span-4 flex gap-2 md:hidden">
          <CurrencySwitch current={await currency()} />
          <LanguageSwitch />
        </div>
        <div className="col-span-4 sm:col-span-4 lg:col-span-6 lg:text-right">
          <p className="flex flex-wrap gap-x-5 gap-y-2 *:whitespace-nowrap lg:justify-end">
            <Link href="/privacy" className="transition-colors hover:text-white hover:underline">
              {t('privacy')}
            </Link>
            <Link href="/dmca" className="transition-colors hover:text-white hover:underline">
              {t('dmca')}
            </Link>
            <a
              href="https://github.com/Tahasinur/Arcedia"
              className="transition-colors hover:text-white hover:underline"
            >
              {t('source')}
            </a>
            <span className="text-stone-400">{t('by')}</span>
          </p>
        </div>
      </div>
      <p className="border-t border-white/6 bg-night-soft py-3 text-center text-sm text-stone-400">
        {t('demoNote')}
      </p>
    </footer>
  );
}
