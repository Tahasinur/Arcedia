'use client';

import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { call } from '@/lib/client';

export function ConnectPayouts() {
  const t = useTranslations('seller');
  const router = useRouter();
  return (
    <button
      type="button"
      className="btn-primary"
      onClick={async () => {
        const res = await call<{ url: string | null }>('/api/bff/seller/payouts/onboarding', {
          method: 'POST',
        });
        if (res.url) window.location.href = res.url;
        else router.refresh();
      }}
    >
      {t('connect')}
    </button>
  );
}
