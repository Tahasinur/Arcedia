'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { timeLeft } from '@/lib/time-left';

/** Time left until a deadline. `now` comes from the server, so the first render matches. */
export function Countdown({ until, now }: { until: string; now: number }) {
  const t = useTranslations('trade.left');
  const router = useRouter();
  const end = new Date(until).getTime();
  const [current, setCurrent] = useState(now);
  const over = current >= end;

  useEffect(() => {
    if (over) return;
    const timer = setInterval(() => setCurrent(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [over]);

  // The server applies the deadline a few seconds later: ask until the page has moved on.
  useEffect(() => {
    if (!over) return;
    let asked = 0;
    const timer = setInterval(() => {
      router.refresh();
      asked += 1;
      if (asked >= 10) clearInterval(timer);
    }, 6000);
    return () => clearInterval(timer);
  }, [over, router]);

  if (over) return <span>{t('over')}</span>;
  const left = timeLeft(end - current);
  return <span className="tabular-nums">{t(left.unit, left)}</span>;
}
