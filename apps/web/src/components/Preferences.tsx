'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useRouter as useNextRouter } from 'next/navigation';
import { useTransition } from 'react';
import type { Currency } from '@arcedia/contracts';
import { usePathname, useRouter } from '@/i18n/navigation';
import { toast } from '@/lib/toast';

export function CurrencySwitch({ current }: { current: Currency }) {
  const t = useTranslations('nav');
  const tc = useTranslations('common');
  const router = useNextRouter();
  const [pending, start] = useTransition();
  return (
    <select
      aria-label={t('currency')}
      value={current}
      disabled={pending}
      onChange={async (e) => {
        try {
          const res = await fetch('/api/prefs', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ currency: e.target.value }),
          });
          if (!res.ok) throw new Error(tc('error'));
          start(() => router.refresh());
        } catch (err) {
          toast.error((err as Error).message || tc('error'));
        }
      }}
      className="min-h-[36px] rounded-lg bg-white/15 px-2 py-1.5 text-base font-semibold sm:text-xs [&>option]:text-ink"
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
      className="min-h-[36px] min-w-[36px] rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold hover:bg-white/25"
      title={t('language')}
    >
      {next.toUpperCase()}
    </button>
  );
}
