import { isInternalPath, normalizePath, resolveRoute, rewriteCanonicalUrl } from './routes.js';

describe('route table', () => {
  it.each([
    ['/auth/login', 'identity'],
    ['/admin/users/1', 'identity'],
    ['/admin/products/1', 'catalog'],
    ['/products?q=x', 'catalog'],
    ['/seller/products', 'catalog'],
    ['/seller/orders', 'orders'],
    ['/webhooks/stripe', 'payments'],
    ['/realtime/socket.io/', 'engagement'],
    ['/ai/chat', 'ai'],
  ])('%s → %s', (path, service) => {
    expect(resolveRoute(path)?.service).toBe(service);
  });

  it('does not match partial words', () => {
    expect(resolveRoute('/productsX')).toBeUndefined();
  });

  it('detects internal endpoints anywhere in the path, including encoded and traversal forms', () => {
    expect(isInternalPath('/internal/quote')).toBe(true);
    expect(isInternalPath('/users/internal/lookup')).toBe(true);
    expect(isInternalPath('/users/%69nternal/lookup')).toBe(true);
    expect(isInternalPath('/users/%2569nternal/lookup')).toBe(true);
    expect(isInternalPath('/orders/../internal/orders/1')).toBe(true);
    expect(isInternalPath('/products/internals-guide')).toBe(false);
  });

  it('canonicalizes valid paths and rejects malformed, traversal, and over-nested encodings', () => {
    expect(normalizePath('/api//auth/%6cogin')).toBe('/api/auth/login');
    expect(normalizePath('/api/webhooks/%2e%2e/auth/login')).toBeNull();
    expect(normalizePath('/api/users/%ZZ')).toBeNull();
    expect(normalizePath('/api/users\\internal')).toBeNull();
    expect(normalizePath('/api/users/%25252569nternal')).toBeNull();
  });

  it('rewrites canonicalized proxy paths cleanly across double slashes, mixed case, and percent-encoded prefixes', () => {
    const apiPrefix = /^\/api(?=\/|$)/i;
    expect(rewriteCanonicalUrl('/api//products?q=art%20pack', apiPrefix)).toBe(
      '/products?q=art%20pack',
    );
    expect(rewriteCanonicalUrl('//api/products', apiPrefix)).toBe('/products');
    expect(rewriteCanonicalUrl('/%61pi/products', apiPrefix)).toBe('/products');
    expect(rewriteCanonicalUrl('/API/products/hello%20world', apiPrefix)).toBe(
      '/products/hello%20world',
    );
  });
});
