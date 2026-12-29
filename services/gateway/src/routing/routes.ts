import type { ServiceName } from '../config.js';

/**
 * Public API surface: `/api/<path>` is forwarded to the service that owns `<path>`.
 * The first matching prefix wins, so more specific prefixes come first.
 */
export const ROUTES: { prefix: string; service: ServiceName; websocket?: boolean }[] = [
  // identity
  { prefix: '/auth', service: 'identity' },
  { prefix: '/users', service: 'identity' },
  { prefix: '/stores', service: 'identity' },
  { prefix: '/admin/users', service: 'identity' },
  { prefix: '/admin/stores', service: 'identity' },
  { prefix: '/admin/audit', service: 'identity' },
  { prefix: '/admin/stats', service: 'identity' },
  // catalog
  { prefix: '/categories', service: 'catalog' },
  { prefix: '/products', service: 'catalog' },
  { prefix: '/currency', service: 'catalog' },
  { prefix: '/reports', service: 'catalog' },
  { prefix: '/dmca', service: 'catalog' },
  { prefix: '/seller/products', service: 'catalog' },
  { prefix: '/seller/uploads', service: 'catalog' },
  { prefix: '/admin/products', service: 'catalog' },
  { prefix: '/admin/reports', service: 'catalog' },
  { prefix: '/admin/dmca', service: 'catalog' },
  { prefix: '/admin/catalog-stats', service: 'catalog' },
  // orders
  { prefix: '/cart', service: 'orders' },
  { prefix: '/checkout', service: 'orders' },
  { prefix: '/orders', service: 'orders' },
  { prefix: '/seller/orders', service: 'orders' },
  { prefix: '/seller/sales', service: 'orders' },
  { prefix: '/seller/coupons', service: 'orders' },
  { prefix: '/admin/orders', service: 'orders' },
  // payments
  { prefix: '/payments', service: 'payments' },
  { prefix: '/webhooks/stripe', service: 'payments' },
  { prefix: '/webhooks/sslcommerz', service: 'payments' },
  { prefix: '/seller/payouts', service: 'payments' },
  { prefix: '/admin/payments', service: 'payments' },
  { prefix: '/admin/payouts', service: 'payments' },
  // trades
  { prefix: '/trades', service: 'trades' },
  { prefix: '/disputes', service: 'trades' },
  { prefix: '/admin/disputes', service: 'trades' },
  // engagement
  { prefix: '/reviews', service: 'engagement' },
  { prefix: '/wishlist', service: 'engagement' },
  { prefix: '/follows', service: 'engagement' },
  { prefix: '/conversations', service: 'engagement' },
  { prefix: '/notifications', service: 'engagement' },
  { prefix: '/realtime', service: 'engagement', websocket: true },
  { prefix: '/seller/reviews', service: 'engagement' },
  { prefix: '/reputation', service: 'engagement' },
  // ai
  { prefix: '/ai', service: 'ai' },
];

/**
 * Canonicalizes a request path before routing, authorization, internal-path blocking, or rate
 * limiting. Iteratively percent-decodes (rejecting invalid `%` sequences, backslashes, control
 * characters, and `.` / `..` dot-segments) and collapses repeated slashes. Returns `null` when
 * the path is malformed or attempts traversal.
 */
export function normalizePath(rawPath: string): string | null {
  const withoutQuery = rawPath.split('?')[0] ?? '';
  let decoded = withoutQuery;
  for (let i = 0; i < 3; i++) {
    let next: string;
    try {
      next = decodeURIComponent(decoded);
    } catch {
      return null;
    }
    if (next === decoded) break;
    decoded = next;
  }
  try {
    if (decodeURIComponent(decoded) !== decoded) return null;
  } catch {
    return null;
  }
  for (let i = 0; i < decoded.length; i++) {
    const code = decoded.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x5c) return null;
  }
  const segments = decoded.split('/');
  if (segments.some((s) => s === '.' || s === '..')) return null;
  const collapsed = decoded.replace(/\/{2,}/g, '/');
  return collapsed.startsWith('/') ? collapsed : `/${collapsed}`;
}

/**
 * Rewrites a request URL using its canonicalized path (preserving query string) so non-canonical
 * prefixes like `/api//products`, `//api/products`, or `/%61pi/products` strip cleanly.
 */
export function rewriteCanonicalUrl(rawUrl: string, prefixPattern: RegExp): string {
  const qIndex = rawUrl.indexOf('?');
  const rawPath = qIndex >= 0 ? rawUrl.slice(0, qIndex) : rawUrl;
  const query = qIndex >= 0 ? rawUrl.slice(qIndex) : '';
  const canonical = normalizePath(rawPath) ?? rawPath;
  const stripped = canonical.replace(prefixPattern, '') || '/';
  const encoded = stripped
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `${encoded.startsWith('/') ? encoded : `/${encoded}`}${query}`;
}

export function resolveRoute(path: string) {
  return ROUTES.find(
    (r) => path === r.prefix || path.startsWith(`${r.prefix}/`) || path.startsWith(`${r.prefix}?`),
  );
}

/** Service-to-service endpoints are never reachable from outside. */
export const isInternalPath = (path: string) => {
  const canonical = normalizePath(path);
  return canonical === null || /(^|\/)internal(\/|$)/i.test(canonical);
};
