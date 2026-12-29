export type FunnelEventName =
  'view_product' | 'add_to_cart' | 'begin_checkout' | 'purchase_complete' | 'follow_creator';

declare global {
  interface Window {
    plausible?: (event: string, opts?: { props?: Record<string, string | number> }) => void;
    posthog?: { capture: (event: string, props?: Record<string, string | number>) => void };
  }
}

/**
 * Privacy-friendly, cookieless funnel analytics (Plausible / PostHog compatible).
 * Sends zero PII and is a clean no-op unless an analytics script is configured on the host.
 */
export function trackFunnelEvent(event: FunnelEventName, props?: Record<string, string | number>) {
  if (typeof window === 'undefined') return;
  try {
    window.plausible?.(event, props ? { props } : undefined);
    window.posthog?.capture(event, props);
  } catch {
    // Analytics must never interrupt commerce flows.
  }
}
