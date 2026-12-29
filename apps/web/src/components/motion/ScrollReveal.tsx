'use client';

import { useEffect, useRef, useState } from 'react';

interface ScrollRevealProps {
  children: React.ReactNode;
  className?: string;
  /** Optional entrance delay in ms for sequential bands. */
  delayMs?: number;
  /** Subtle scroll-linked parallax shift in pixels (0 = disabled). */
  parallax?: number;
}

/**
 * Scroll-linked section reveal & optional vertical depth drift.
 * Immediately visible under `prefers-reduced-motion: reduce` and in non-IO environments.
 */
export function ScrollReveal({
  children,
  className = '',
  delayMs = 0,
  parallax = 0,
}: ScrollRevealProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reduced || typeof IntersectionObserver === 'undefined') {
      setShown(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setShown(true);
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -32px 0px' },
    );
    observer.observe(el);

    let raf = 0;
    const onScroll = () => {
      if (!parallax || raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        const rect = el.getBoundingClientRect();
        const vh = window.innerHeight || 1;
        const norm = Math.max(-1, Math.min(1, (rect.top + rect.height / 2 - vh / 2) / vh));
        el.style.setProperty('--parallax-y', `${(norm * parallax).toFixed(1)}px`);
      });
    };

    if (parallax) {
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    }

    return () => {
      observer.disconnect();
      if (parallax) window.removeEventListener('scroll', onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [parallax]);

  return (
    <div
      ref={ref}
      className={`transition-all duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] will-change-transform ${
        shown ? 'opacity-100' : 'translate-y-4 opacity-0'
      } ${className}`}
      style={{
        transitionDelay: delayMs ? `${delayMs}ms` : undefined,
        transform: shown && parallax ? 'translateY(var(--parallax-y, 0px))' : undefined,
      }}
    >
      {children}
    </div>
  );
}
