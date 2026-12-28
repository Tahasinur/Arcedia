'use client';

import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { call } from '@/lib/client';
import { toast } from '@/lib/toast';
import { Spinner } from '@/components/ui/Spinner';

export function WishlistRemove({ productId }: { productId: string }) {
  const t = useTranslations('wishlist');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      aria-label={t('remove')}
      title={t('remove')}
      onClick={async () => {
        setBusy(true);
        try {
          await call(`/api/bff/wishlist/${productId}`, { method: 'DELETE' });
          router.refresh();
        } catch (err) {
          toast.error((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
      className="grid h-9 w-9 place-items-center rounded-full bg-white ring-1 ring-stone-200 hover:ring-ink"
    >
      {busy ? <Spinner /> : <X className="h-4 w-4" />}
    </button>
  );
}
