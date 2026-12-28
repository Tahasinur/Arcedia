'use client';

import { useRef } from 'react';
import { useRouter } from '@/i18n/navigation';
import { useRealtime } from '@/lib/realtime';

/** Reloads the page data when the other side acts, a deadline passes, or the socket reconnects. */
export function LiveTrade({ tradeId }: { tradeId: string }) {
  const router = useRouter();
  const sawDisconnect = useRef(false);
  useRealtime<{ tradeId: string }>('trade', (e) => {
    if (e.tradeId === tradeId) router.refresh();
  });
  useRealtime('disconnect', () => {
    sawDisconnect.current = true;
  });
  // Refresh only on reconnects after an actual drop, avoiding a redundant SSR-mount refresh
  // while never missing the first reconnect after SPA navigation onto an already-open socket.
  useRealtime('connect', () => {
    if (!sawDisconnect.current) return;
    sawDisconnect.current = false;
    router.refresh();
  });
  return null;
}
