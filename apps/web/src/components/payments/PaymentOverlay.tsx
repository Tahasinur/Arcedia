'use client';

import { Clock, CreditCard, Lock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export type PaymentPhase =
  | { kind: 'processing' }
  | { kind: 'success'; amount: string; card?: string }
  | { kind: 'pending' }
  | { kind: 'failed'; reason: string };

const CONFETTI = ['#8246c1', '#fde047', '#ffffff', '#38bdf8', '#f472b6', '#a3e635'];
const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Full-screen payment feedback: an animated wait while the processor answers, then an approved,
 * pending-confirmation, or declined screen with accessible modal focus trapping and AA contrast.
 */
export function PaymentOverlay({
  phase,
  onSuccessPrimary,
  onSuccessSecondary,
  onRetry,
}: {
  phase: PaymentPhase | null;
  onSuccessPrimary: () => void;
  onSuccessSecondary: () => void;
  onRetry: () => void;
}) {
  const t = useTranslations('pay');
  const [step, setStep] = useState(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const steps = [t('steps.validating'), t('steps.bank'), t('steps.confirming')];

  useEffect(() => {
    if (phase?.kind !== 'processing') return;
    setStep(0);
    const id = setInterval(() => setStep((s) => Math.min(s + 1, steps.length - 1)), 1300);
    return () => clearInterval(id);
  }, [phase?.kind, steps.length]);

  const isOpen = Boolean(phase);
  const phaseKind = phase?.kind ?? null;

  useEffect(() => {
    if (!isOpen) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const root = dialogRef.current;
      if (!root) return;
      const nodes = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (nodes.length === 0) {
        e.preventDefault();
        root.focus();
        return;
      }
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement;
      if (!active || !root.contains(active) || active === root) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }
      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!phaseKind) return;
    const raf = requestAnimationFrame(() => {
      const root = dialogRef.current;
      if (!root) return;
      const first = root.querySelector<HTMLElement>(FOCUSABLE);
      (first ?? root).focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [phaseKind]);

  if (!phase) return null;
  return createPortal(
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-[80] outline-none"
      role="dialog"
      aria-modal="true"
      aria-labelledby="payment-overlay-title"
      aria-live="assertive"
    >
      {phase.kind === 'processing' && (
        <div className="grid h-full motion-safe:animate-fade-in place-items-center bg-white/95 px-6 backdrop-blur-sm">
          <div className="flex flex-col items-center text-center">
            <div className="relative grid h-36 w-36 place-items-center">
              <span className="absolute inset-0 motion-safe:animate-ping rounded-full bg-accent-500/15" />
              <span className="absolute inset-3 rounded-full bg-accent-50" />
              <svg
                viewBox="0 0 100 100"
                className="absolute inset-0 h-full w-full motion-safe:animate-spin"
              >
                <defs>
                  <linearGradient id="pay-ring" x1="0" x2="1" y1="0" y2="1">
                    <stop offset="0%" stopColor="#8246c1" />
                    <stop offset="100%" stopColor="#8246c1" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <circle
                  cx="50"
                  cy="50"
                  r="46"
                  fill="none"
                  stroke="url(#pay-ring)"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray="200 90"
                />
              </svg>
              <CreditCard className="relative h-12 w-12 motion-safe:animate-[float_2.4s_ease-in-out_infinite] text-accent-600" />
            </div>
            <h2 id="payment-overlay-title" className="mt-8 font-display text-3xl">
              {t('processing')}
            </h2>
            <p key={step} className="mt-2 h-6 motion-safe:animate-fade-up text-stone-500">
              {steps[step]}
            </p>
            <div className="mt-6 flex gap-2">
              {steps.map((s, i) => (
                <span
                  key={s}
                  className={`h-1.5 rounded-full transition-all duration-500 ${i <= step ? 'w-8 bg-accent-500' : 'w-4 bg-stone-200'}`}
                />
              ))}
            </div>
            <p className="mt-10 flex items-center gap-1.5 text-xs text-stone-500">
              <Lock className="h-3.5 w-3.5" /> {t('secure')}
            </p>
          </div>
        </div>
      )}

      {phase.kind === 'success' && (
        <div className="relative grid h-full motion-safe:animate-[circle-reveal_0.6s_cubic-bezier(0.22,1,0.36,1)_both] place-items-center overflow-hidden bg-emerald-700 px-6 text-white">
          {Array.from({ length: 48 }, (_, i) => (
            <span
              key={i}
              aria-hidden="true"
              className="hidden motion-safe:block absolute top-0 h-3 w-2 rounded-sm"
              style={{
                left: `${(i * 37) % 100}%`,
                background: CONFETTI[i % CONFETTI.length],
                animation: `confetti-fall ${2.2 + (i % 5) * 0.35}s ${0.35 + (i % 7) * 0.12}s cubic-bezier(0.25, 0.46, 0.45, 0.94) both`,
                ['--drift' as string]: `${((i * 53) % 120) - 60}px`,
                ['--spin' as string]: `${(i % 2 ? 1 : -1) * (360 + i * 20)}deg`,
              }}
            />
          ))}
          <div className="relative flex max-w-md flex-col items-center text-center">
            <svg viewBox="0 0 120 120" className="h-32 w-32" aria-hidden="true">
              <circle
                cx="60"
                cy="60"
                r="54"
                fill="none"
                stroke="white"
                strokeWidth="6"
                className="motion-safe:animate-[draw_0.6s_0.35s_ease-out_both]"
                strokeDasharray="340"
              />
              <path
                d="M36 62 l16 16 l32 -34"
                fill="none"
                stroke="white"
                strokeWidth="8"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="motion-safe:animate-[draw_0.4s_0.9s_ease-out_both]"
                strokeDasharray="80"
              />
            </svg>
            <h2
              id="payment-overlay-title"
              className="mt-6 motion-safe:animate-[fade-up_0.5s_1s_both] font-display text-4xl"
            >
              {t('approvedTitle')}
            </h2>
            <p className="mt-2 motion-safe:animate-[fade-up_0.5s_1.1s_both] text-lg text-emerald-50">
              {t('approvedText', { amount: phase.amount })}
            </p>
            {phase.card && (
              <p className="mt-1 motion-safe:animate-[fade-up_0.5s_1.2s_both] text-sm text-emerald-100">
                {phase.card}
              </p>
            )}
            <div className="mt-8 flex motion-safe:animate-[fade-up_0.5s_1.35s_both] flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={onSuccessPrimary}
                className="btn min-h-[44px] bg-white px-6 py-3 text-emerald-800 hover:bg-emerald-50"
              >
                {t('viewOrder')}
              </button>
              <button
                type="button"
                onClick={onSuccessSecondary}
                className="btn min-h-[44px] border border-white/70 px-6 py-3 text-white hover:bg-white/15"
              >
                {t('keepShopping')}
              </button>
            </div>
          </div>
        </div>
      )}

      {phase.kind === 'pending' && (
        <div className="grid h-full motion-safe:animate-fade-in place-items-center bg-indigo-900 px-6 text-white">
          <div className="flex max-w-md flex-col items-center text-center">
            <Clock className="h-20 w-20 text-amber-300" aria-hidden="true" />
            <h2 id="payment-overlay-title" className="mt-6 font-display text-3xl">
              {t('pendingTitle')}
            </h2>
            <p className="mt-3 text-base text-indigo-100">{t('pendingText')}</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={onSuccessPrimary}
                className="btn min-h-[44px] bg-white px-6 py-3 text-indigo-900 hover:bg-indigo-50"
              >
                {t('viewOrder')}
              </button>
              <button
                type="button"
                onClick={onRetry}
                className="btn min-h-[44px] border border-white/70 px-6 py-3 text-white hover:bg-white/15"
              >
                {t('tryAgain')}
              </button>
            </div>
          </div>
        </div>
      )}

      {phase.kind === 'failed' && (
        <div className="grid h-full motion-safe:animate-[circle-reveal_0.5s_cubic-bezier(0.22,1,0.36,1)_both] place-items-center bg-rose-700 px-6 text-white">
          <div className="flex max-w-md flex-col items-center text-center">
            <svg
              viewBox="0 0 120 120"
              className="h-32 w-32 motion-safe:animate-[shake_0.45s_1s_both]"
              aria-hidden="true"
            >
              <circle
                cx="60"
                cy="60"
                r="54"
                fill="none"
                stroke="white"
                strokeWidth="6"
                className="motion-safe:animate-[draw_0.6s_0.3s_ease-out_both]"
                strokeDasharray="340"
              />
              <path
                d="M42 42 l36 36 M78 42 l-36 36"
                fill="none"
                stroke="white"
                strokeWidth="8"
                strokeLinecap="round"
                className="motion-safe:animate-[draw_0.45s_0.8s_ease-out_both]"
                strokeDasharray="110"
              />
            </svg>
            <h2
              id="payment-overlay-title"
              className="mt-6 motion-safe:animate-[fade-up_0.5s_0.9s_both] font-display text-4xl"
            >
              {t('declinedTitle')}
            </h2>
            <p className="mt-2 motion-safe:animate-[fade-up_0.5s_1s_both] text-lg text-rose-50">
              {phase.reason === 'stripe_unavailable'
                ? t('stripeUnavailable')
                : t.has(`reasons.${phase.reason}`)
                  ? t(`reasons.${phase.reason}` as 'reasons.card_declined')
                  : t('reasons.generic')}
            </p>
            <button
              type="button"
              onClick={onRetry}
              className="btn mt-8 min-h-[44px] motion-safe:animate-[fade-up_0.5s_1.15s_both] bg-white px-6 py-3 text-rose-800 hover:bg-rose-50"
            >
              {t('tryAgain')}
            </button>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
