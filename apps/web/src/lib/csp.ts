const origin = (url: string) => {
  try {
    const { protocol, host } = new URL(url);
    return `${protocol}//${host} ${protocol === 'https:' ? 'wss' : 'ws'}://${host}`;
  } catch {
    return '';
  }
};

/**
 * What the pages may load. Built at run time because the API address is only known then.
 * Inline scripts stay allowed: the pages are cached, so they cannot carry a one-time nonce.
 */
export function contentSecurityPolicy(gateway: string, development = false) {
  const gwOrigin = origin(gateway);
  const connect = `'self'${gwOrigin ? ` ${gwOrigin}` : ''} https://api.stripe.com https://api.cloudinary.com`;
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline' https://js.stripe.com${development ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' https: blob:",
    "font-src 'self' data:",
    `connect-src ${connect}${development ? ' ws:' : ''}`,
    'frame-src https://js.stripe.com https://hooks.stripe.com',
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}
