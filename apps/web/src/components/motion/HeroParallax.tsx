'use client';

import { useEffect, useRef } from 'react';

/**
 * Scroll-linked motion container for hero foreground copy:
 * gently translates and softens opacity as the user scrolls past the hero, staying synchronized
 * with the WebGL 3D glass card deck's scroll camera.
 */
export function HeroParallax({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    let raf = 0;
    const update = () => {
      raf = 0;
      const y = Math.min(1, Math.max(0, window.scrollY / 520));
      el.style.transform = `translate3d(0, ${(y * 28).toFixed(1)}px, 0)`;
      el.style.opacity = String(Math.max(0.25, 1 - y * 0.65));
    };
    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div ref={ref} className={`will-change-transform ${className}`}>
      {children}
    </div>
  );
}
