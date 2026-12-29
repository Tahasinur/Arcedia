'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Spinner } from './Spinner';

/**
 * Accessible two-step inline confirmation for destructive or financial actions.
 * Prevents accidental single-click mutations, manages focus & Escape disarm, and locks out
 * same-tick double submits synchronously.
 */
export function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
  disabled,
  className = 'btn-outline',
  confirmClassName = 'btn bg-rose-700 text-white hover:bg-rose-800',
}: {
  label: string;
  confirmLabel?: string;
  onConfirm: () => Promise<void> | void;
  disabled?: boolean;
  className?: string;
  confirmClassName?: string;
}) {
  const tc = useTranslations('common');
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const shouldRestoreFocus = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (armed) {
      confirmRef.current?.focus();
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && !busyRef.current) {
          shouldRestoreFocus.current = true;
          setArmed(false);
        }
      };
      document.addEventListener('keydown', onKey);
      return () => document.removeEventListener('keydown', onKey);
    } else if (shouldRestoreFocus.current) {
      shouldRestoreFocus.current = false;
      triggerRef.current?.focus();
    }
  }, [armed]);

  if (!armed) {
    return (
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled || busy}
        onClick={() => setArmed(true)}
        className={className}
      >
        {label}
      </button>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <button
        ref={confirmRef}
        type="button"
        disabled={disabled || busy}
        onClick={async () => {
          if (busyRef.current) return;
          busyRef.current = true;
          setBusy(true);
          try {
            await onConfirm();
          } finally {
            busyRef.current = false;
            setBusy(false);
            shouldRestoreFocus.current = true;
            setArmed(false);
          }
        }}
        className={confirmClassName}
      >
        {busy && <Spinner className="h-3.5 w-3.5" />}
        {confirmLabel ?? tc('confirm')}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          shouldRestoreFocus.current = true;
          setArmed(false);
        }}
        className="btn-outline min-h-[32px] px-2.5 py-1 text-xs"
      >
        {tc('cancel')}
      </button>
    </span>
  );
}
