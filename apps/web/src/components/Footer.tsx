import { getTranslations } from 'next-intl/server';
import { currency } from '@/lib/api';
import { CurrencySwitch, LanguageSwitch } from './Preferences';

export async function Footer() {
  const t = await getTranslations('footer');
  return (
    <footer className="mt-16 bg-night text-stone-200">
      <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-8 text-sm sm:flex-row sm:items-center sm:justify-between">
        <p>
          <span className="font-display text-xl text-white">Arcedia</span>
          <span className="mt-1 block">{t('tagline')}</span>
        </p>
        {/* The header has no room for these on phones. */}
        <div className="flex gap-2 md:hidden">
          <CurrencySwitch current={await currency()} />
          <LanguageSwitch />
        </div>
        <p className="flex gap-4">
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
