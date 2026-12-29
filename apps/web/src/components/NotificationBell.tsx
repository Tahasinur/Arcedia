'use client';

import { Bell } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { call } from '@/lib/client';
import { useRealtime } from '@/lib/realtime';
import { toast } from '@/lib/toast';
import { PanelLoader } from '@/components/ui/Spinner';

export interface AppNotification {
  _id: string;
  type: string;
  params: Record<string, string | number>;
  link: string;
  read: boolean;
  createdAt: string;
}

const KNOWN = new Set([
  'welcome',
  'order_paid',
  'new_sale',
  'work_ready',
  'changes_requested',
  'trade_completed',
  'trade_refunded',
  'order_cancelled',
  'refund',
  'dispute_opened',
  'dispute_resolved',
  'price_drop',
  'new_message',
  'asset_updated',
  'new_release',
]);

/** Renders a notification in the reader's language from its type and params. */
export function useNotificationText() {
  const t = useTranslations('notifications.types');
  return (n: AppNotification) =>
    KNOWN.has(n.type) ? t(n.type as 'welcome', n.params) : n.type.replaceAll('_', ' ');
}

export function NotificationBell({ initialUnread }: { initialUnread: number }) {
  const t = useTranslations('notifications');
  const format = useFormatter();
  const text = useNotificationText();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(initialUnread);
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useRealtime<AppNotification>('notification', (n) => {
    setUnread((u) => u + 1);
    setItems((list) => (list ? [n, ...list] : list));
  });

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (!next) return;
    const seq = ++seqRef.current;
    try {
      const list = await call<AppNotification[]>('/api/bff/notifications');
      if (seq !== seqRef.current) return;
      setItems(list);
    } catch (err) {
      if (seq !== seqRef.current) return;
      setItems((prev) => prev ?? []);
      toast.error((err as Error).message);
      return;
    }
    const previousUnread = unread;
    if (previousUnread > 0) {
      setUnread(0);
      try {
        await call('/api/bff/notifications/read', { body: {} });
      } catch (err) {
        setUnread((cur) => cur + previousUnread);
        toast.error((err as Error).message);
      }
    }
  };

  return (
    <div
      ref={ref}
      className="relative"
      onBlur={(e) => {
        if (open && !ref.current?.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        className="relative grid min-h-[44px] min-w-[44px] place-items-center rounded-lg hover:bg-white/15"
        aria-label={t('title')}
        aria-expanded={open}
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute top-0.5 right-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-accent-500 px-1 text-[11px] font-bold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] origin-top-right animate-scale-in overflow-hidden rounded-xl border border-white/14 bg-night/95 text-white shadow-[0_24px_60px_-14px_rgba(0,0,0,0.85)] backdrop-blur-xl">
          <p className="border-b border-white/10 px-4 py-3 text-sm font-semibold text-white">
            {t('title')}
          </p>
          <div className="max-h-96 overflow-y-auto p-1.5">
            {items === null ? (
              <PanelLoader className="py-6" />
            ) : items.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-stone-400">{t('empty')}</p>
            ) : (
              items.map((n) => (
                <Link
                  key={n._id}
                  href={n.link || '/'}
                  onClick={() => setOpen(false)}
                  className={`block rounded-lg px-3 py-2.5 text-sm transition-colors hover:bg-white/10 ${n.read ? 'text-stone-300' : 'bg-accent-600/20 text-white'}`}
                >
                  <span className="block">{text(n)}</span>
                  <span className="mt-0.5 block text-xs text-stone-400">
                    {format.relativeTime(new Date(n.createdAt))}
                  </span>
                </Link>
              ))
            )}
          </div>
          <Link
            href="/messages"
            onClick={() => setOpen(false)}
            className="block border-t border-white/10 px-4 py-2.5 text-center text-sm font-medium text-accent-100 transition-colors hover:bg-white/10 hover:text-white"
          >
            {t('messages')}
          </Link>
        </div>
      )}
    </div>
  );
}
