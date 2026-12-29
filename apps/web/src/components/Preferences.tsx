'use client';

import type { Currency } from '@arcedia/contracts';
import { Check, ChevronDown } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter as useNextRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { usePathname, useRouter } from '@/i18n/navigation';
import { toast } from '@/lib/toast';

const CURRENCY_OPTIONS: { value: Currency; label: string; symbol: string }[] = [
  { value: 'USD', label: 'USD', symbol: '$' },
  { value: 'BDT', label: 'BDT', symbol: '৳' },
];

export function CurrencySwitch({ current }: { current: Currency }) {
  const t = useTranslations('nav');
  const tc = useTranslations('common');
  const router = useNextRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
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

  const choose = async (value: Currency) => {
    setOpen(false);
    if (value === current) return;
    try {
      const res = await fetch('/api/prefs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currency: value }),
      });
      if (!res.ok) throw new Error(tc('error'));
      start(() => router.refresh());
    } catch (err) {
      toast.error((err as Error).message || tc('error'));
    }
  };

  const active = CURRENCY_OPTIONS.find((o) => o.value === current) ?? CURRENCY_OPTIONS[0];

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
        disabled={pending}
        aria-label={t('currency')}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.08] px-3 py-1.5 text-xs font-semibold text-white transition-all hover:border-white/25 hover:bg-white/[0.14] disabled:opacity-50"
      >
        <span>
          {active.label} {active.symbol}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-stone-300 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={t('currency')}
          className="absolute right-0 z-40 mt-2 w-36 origin-top-right animate-scale-in overflow-hidden rounded-xl border border-white/14 bg-night/95 p-1.5 text-white shadow-[0_24px_60px_-14px_rgba(0,0,0,0.85)] backdrop-blur-xl"
        >
          {CURRENCY_OPTIONS.map((opt) => {
            const selected = opt.value === current;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => choose(opt.value)}
                className={`flex min-h-[38px] w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                  selected
                    ? 'bg-accent-600/25 font-semibold text-white'
                    : 'text-stone-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span>
                  {opt.label} <span className="text-stone-400">{opt.symbol}</span>
                </span>
                {selected && <Check className="h-4 w-4 text-accent-500" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function LanguageSwitch() {
  const t = useTranslations('nav');
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const next = locale === 'es' ? 'en' : 'es';
  return (
    <button
      type="button"
      onClick={() => router.replace(pathname + window.location.search, { locale: next })}
      className="min-h-[38px] min-w-[38px] cursor-pointer rounded-lg border border-white/12 bg-white/[0.08] px-3 py-1.5 text-xs font-semibold text-white transition-all hover:border-white/25 hover:bg-white/[0.14]"
      title={t('language')}
    >
      {next.toUpperCase()}
    </button>
  );
}
