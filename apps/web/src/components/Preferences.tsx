'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useRouter as useNextRouter } from 'next/navigation';
import { useTransition } from 'react';
import type { Currency } from '@arcedia/contracts';
import { usePathname, useRouter } from '@/i18n/navigation';

export function CurrencySwitch({ current }: { current: Currency }) {
  const t = useTranslations('nav');
  const router = useNextRouter();
  const [pending, start] = useTransition();
  return (
    <select
      aria-label={t('currency')}
      value={current}
      disabled={pending}
      onChange={async (e) => {
        await fetch('/api/prefs', {
          method: 'POST',
          body: JSON.stringify({ currency: e.target.value }),
        });
        start(() => router.refresh());
      }}
      className="rounded-lg bg-white/15 px-2 py-1.5 text-xs font-semibold [&>option]:text-ink"
    >
      <option value="USD">USD $</option>
      <option value="BDT">BDT ৳</option>
    </select>
  );
}

export function LanguageSwitch() {
  const t = useTranslations('nav');
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const next = locale === 'es' ? 'en' : 'es';
  return (
    <button
      type="button"
      onClick={() => router.replace(pathname + window.location.search, { locale: next })}
      className="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold hover:bg-white/25"
      title={t('language')}
    >
      {next.toUpperCase()}
    </button>
  );
}
