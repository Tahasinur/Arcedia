'use client';

import { Bell, BellOff } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { trackFunnelEvent } from '@/lib/analytics';
import { call } from '@/lib/client';
import { toast } from '@/lib/toast';

/** Follow Creator button for release alerts (BIZ-14). */
export function FollowStoreButton({
  storeId,
  initialFollowing,
  initialCount,
  signedIn,
}: {
  storeId: string;
  initialFollowing: boolean;
  initialCount: number;
  signedIn: boolean;
}) {
  const t = useTranslations('store');
  const router = useRouter();
  const [following, setFollowing] = useState(initialFollowing);
  const [count, setCount] = useState(initialCount);
  const [busy, setBusy] = useState(false);

  const toggle = async () => {
    if (!signedIn) {
      router.push('/login');
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const res = await call<{ following: boolean; count: number }>(
        `/api/bff/follows/stores/${storeId}`,
        { method: following ? 'DELETE' : 'POST', body: following ? undefined : {} },
      );
      setFollowing(res.following);
      setCount(res.count);
      if (res.following) trackFunnelEvent('follow_creator', { storeId });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void toggle()}
      aria-pressed={following}
      className={following ? 'btn-outline min-h-[40px] text-xs' : 'btn-accent min-h-[40px] text-xs'}
    >
      {following ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
      {following ? t('following') : t('follow')}
      <span className="rounded-full bg-black/10 px-2 py-0.5 text-[11px]">{count}</span>
    </button>
  );
}
