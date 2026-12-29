'use client';

import {
  ChevronDown,
  FolderDown,
  Heart,
  LogOut,
  MessageCircle,
  Package,
  Shield,
  Store,
  User,
  Wallet,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Link, useRouter } from '@/i18n/navigation';
import { disconnectRealtime } from '@/lib/realtime';
import { toast } from '@/lib/toast';
import { Avatar } from './ui/Avatar';

export function AccountMenu({
  name,
  roles,
  picture,
}: {
  name: string;
  roles: string[];
  picture?: string;
}) {
  const t = useTranslations('nav');
  const tc = useTranslations('common');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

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

  const logout = async () => {
    disconnectRealtime();
    try {
      const res = await fetch('/api/auth/logout', { method: 'POST' });
      if (!res.ok) toast.error(tc('error'));
    } catch {
      toast.error(tc('error'));
    } finally {
      setOpen(false);
      router.push('/');
      router.refresh();
    }
  };

  const item = 'flex min-h-[40px] items-center gap-2 px-4 py-2 text-sm hover:bg-stone-50';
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
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-[44px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium hover:bg-white/15"
        aria-label={t('accountMenu', { name })}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <Avatar name={name} src={picture} size={28} />
        <span className="hidden max-w-28 truncate lg:inline">{name.split(' ')[0]}</span>
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 z-40 mt-2 w-60 origin-top-right animate-scale-in overflow-hidden rounded-2xl bg-white py-1 text-ink shadow-xl ring-1 ring-stone-200"
          onClick={() => setOpen(false)}
        >
          <div className="flex items-center gap-3 border-b border-stone-100 px-4 py-3">
            <Avatar name={name} src={picture} size={40} />
            <span className="min-w-0 truncate font-semibold">{name}</span>
          </div>
          <Link href="/account" role="menuitem" className={item}>
            <User className="h-4 w-4" /> {t('account')}
          </Link>
          <Link href="/account/orders" role="menuitem" className={item}>
            <Package className="h-4 w-4" /> {t('orders')}
          </Link>
          <Link href="/account/library" role="menuitem" className={item}>
            <FolderDown className="h-4 w-4" /> {t('library')}
          </Link>
          <Link href="/account/payment-methods" role="menuitem" className={item}>
            <Wallet className="h-4 w-4" /> {t('paymentMethods')}
          </Link>
          <Link href="/messages" role="menuitem" className={item}>
            <MessageCircle className="h-4 w-4" /> {t('messages')}
          </Link>
          <Link href="/wishlist" role="menuitem" className={item}>
            <Heart className="h-4 w-4" /> {t('wishlist')}
          </Link>
          <Link
            href={roles.includes('seller') ? '/seller' : '/sell'}
            role="menuitem"
            className={item}
          >
            <Store className="h-4 w-4" /> {roles.includes('seller') ? t('sellerCenter') : t('sell')}
          </Link>
          {roles.includes('admin') && (
            <Link href="/admin" role="menuitem" className={item}>
              <Shield className="h-4 w-4" /> {t('admin')}
            </Link>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={logout}
            className={`${item} w-full border-t border-stone-100 text-left`}
          >
            <LogOut className="h-4 w-4" /> {t('logout')}
          </button>
        </div>
      )}
    </div>
  );
}
