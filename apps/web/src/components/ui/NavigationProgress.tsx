'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';

/**
 * Thin bar at the top while the next page loads: it starts when an internal link is clicked,
 * completes when the URL changes, and auto-clears after a safety timeout if navigation aborts.
 */
function Bar() {
  const pathname = usePathname();
  const search = useSearchParams();
  const [state, setState] = useState<'idle' | 'loading' | 'done'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const safetyTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
        return;
      const a = (e.target as Element).closest?.('a');
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      clearTimeout(timer.current);
      clearTimeout(safetyTimer.current);
      setState('loading');
      safetyTimer.current = setTimeout(() => setState('idle'), 10_000);
    };
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      clearTimeout(safetyTimer.current);
    };
  }, []);

  useEffect(() => {
    clearTimeout(safetyTimer.current);
    setState((s) => (s === 'loading' ? 'done' : s));
    timer.current = setTimeout(() => setState('idle'), 450);
    return () => clearTimeout(timer.current);
  }, [pathname, search]);

  if (state === 'idle') return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[70] h-0.5" aria-hidden="true">
      <div
        className={`h-full bg-gold ${
          state === 'loading'
            ? 'motion-safe:animate-[nav-progress_8s_cubic-bezier(0.1,0.8,0.2,1)_forwards] w-1/2 motion-safe:w-0'
            : 'w-full opacity-0 transition-opacity duration-300 delay-150'
        }`}
      />
    </div>
  );
}

export function NavigationProgress() {
  return (
    <Suspense>
      <Bar />
    </Suspense>
  );
}
