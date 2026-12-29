import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { currency } from '@/lib/api';
import { CurrencySwitch, LanguageSwitch } from './Preferences';

export async function Footer() {
  const t = await getTranslations('footer');
  return (
    <footer className="mt-16 bg-night text-stone-200">
      <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-8 text-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="Arcedia" width={197} height={140} className="h-35 w-auto" />
          <p className="mt-2">{t('tagline')}</p>
        </div>
        {/* The header has no room for these on phones. */}
        <div className="flex gap-2 md:hidden">
          <CurrencySwitch current={await currency()} />
          <LanguageSwitch />
        </div>
        <p className="flex flex-wrap gap-x-4 gap-y-1 *:whitespace-nowrap sm:justify-end">
          <Link href="/privacy" className="hover:text-white hover:underline">
            {t('privacy')}
          </Link>
          <Link href="/dmca" className="hover:text-white hover:underline">
            {t('dmca')}
          </Link>
          <a
            href="https://github.com/Tahasinur/Arcedia"
            className="hover:text-white hover:underline"
          >
            {t('source')}
          </a>
          <span>{t('by')}</span>
        </p>
      </div>
      <p className="bg-night-soft py-3 text-center text-xs">{t('demoNote')}</p>
    </footer>
  );
}
