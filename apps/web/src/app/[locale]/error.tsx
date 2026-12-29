'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { captureWebError } from '@/lib/error-tracking';

export default function LocaleError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations('common');
  useEffect(() => {
    captureWebError(error, { source: 'locale-boundary', digest: error.digest });
  }, [error]);
  return (
    <div className="mx-auto max-w-xl px-4 py-20 text-center">
      <div className="card space-y-4 p-8">
        <h1 className="font-display text-3xl">{t('errorTitle')}</h1>
        <p className="text-sm text-stone-600">{t('errorText')}</p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <button type="button" onClick={reset} className="btn-primary min-h-[44px]">
            {t('retry')}
          </button>
          <Link href="/" className="btn-outline min-h-[44px]">
            {t('goHome')}
          </Link>
        </div>
      </div>
    </div>
  );
}
