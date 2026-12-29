'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { call } from '@/lib/client';
import { toast } from '@/lib/toast';
import { Spinner } from '../ui/Spinner';

export function ConnectPayouts() {
  const t = useTranslations('seller');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      className="btn-primary min-h-[44px]"
      onClick={async () => {
        setBusy(true);
        try {
          const res = await call<{ url: string | null }>('/api/bff/seller/payouts/onboarding', {
            method: 'POST',
          });
          if (res.url) window.location.href = res.url;
          else router.refresh();
        } catch (err) {
          toast.error((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy && <Spinner />}
      {t('connect')}
    </button>
  );
}
