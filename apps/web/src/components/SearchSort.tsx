'use client';

import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

/**
 * Custom styled auto-submitting sort dropdown (replaces OS-default `<select>` popup)
 * that stays synchronized across Back/Forward and filter resets.
 */
export function SearchSortSelect({
  defaultValue,
  options,
}: {
  defaultValue: string;
  options: { value: string; label: string }[];
}) {
  const [selected, setSelected] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const hiddenRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSelected(defaultValue);
  }, [defaultValue]);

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

  const active = options.find((o) => o.value === selected) ?? options[0];

  const pick = (value: string) => {
    setSelected(value);
    setOpen(false);
    if (hiddenRef.current) {
      hiddenRef.current.value = value;
      hiddenRef.current.form?.requestSubmit();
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
      <input ref={hiddenRef} type="hidden" name="sort" value={selected} />
      <button
        ref={triggerRef}
        id="sort"
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border border-stone-300/90 bg-white px-3.5 py-2 text-sm font-medium text-ink transition-all hover:border-stone-400 focus:border-accent-500 sm:min-h-[40px]"
      >
        <span>{active?.label}</span>
        <ChevronDown
          className={`h-4 w-4 text-stone-500 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute right-0 z-40 mt-2 w-48 origin-top-right animate-scale-in overflow-hidden rounded-xl border border-stone-200 bg-white p-1.5 text-ink shadow-xl"
        >
          {options.map((opt) => {
            const isCurrent = opt.value === selected;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isCurrent}
                onClick={() => pick(opt.value)}
                className={`flex min-h-[38px] w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                  isCurrent
                    ? 'bg-accent-50 font-semibold text-accent-700'
                    : 'text-stone-700 hover:bg-stone-100 hover:text-ink'
                }`}
              >
                <span>{opt.label}</span>
                {isCurrent && <Check className="h-4 w-4 text-accent-600" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
