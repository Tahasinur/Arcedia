'use client';

import { useRouter } from '@/i18n/navigation';
import { useRealtime } from '@/lib/realtime';

/** Reloads the page data when the other side acts, a deadline passes or the money moves. */
export function LiveTrade({ tradeId }: { tradeId: string }) {
  const router = useRouter();
  useRealtime<{ tradeId: string }>('trade', (e) => {
    if (e.tradeId === tradeId) router.refresh();
  });
  // Something may have changed while the connection was down.
  useRealtime('connect', () => router.refresh());
  return null;
}
