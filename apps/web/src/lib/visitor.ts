import { SITE_URL } from './gateway';

/** The Cloudflare relay proves who it is with the key; anyone else could send its headers. */
function isRelay(from: Headers) {
  const key = process.env.WEB_PROXY_KEY;
  return Boolean(key) && from.get('x-web-key') === key;
}

/**
 * Tells the gateway who the visitor is. The website calls the API from its own server, so it
 * forwards the browser's address with WEB_PROXY_KEY; the gateway ignores it without that key.
 *
 * CLIENT_IP_HEADER names the header the host fills in itself (Cloudflare: `cf-connecting-ip`).
 * Without it the last `x-forwarded-for` entry counts: visitors can make up the ones before it.
 * The Cloudflare relay (deploy/cloudflare) stands in between, so it names the visitor itself and
 * proves who it is with the same key.
 */
export function visitorHeaders(from: Headers): Record<string, string> {
  const named = process.env.CLIENT_IP_HEADER;
  const key = process.env.WEB_PROXY_KEY;
  const relayed = isRelay(from) && from.get('x-client-ip');
  const ip =
    relayed ||
    (named && from.get(named)) ||
    from.get('x-forwarded-for')?.split(',').at(-1)?.trim() ||
    '';
  return {
    'x-client-ip': ip,
    'x-client-user-agent': from.get('user-agent') ?? '',
    ...(key && { 'x-web-key': key }),
  };
}

/**
 * Where Google sends the visitor back: the address they started from, because the cookie that
 * protects the sign-in only exists there. Google itself refuses addresses not registered with it.
 */
export function googleRedirectUri(from: Headers) {
  const site = (isRelay(from) && from.get('x-relay-origin')) || SITE_URL;
  return `${site}/api/auth/google/callback`;
}

/**
 * True when another site's page sent this request with the visitor's cookies, or tried to sign
 * the visitor in to an account of its choice. Tools that are not browsers send neither header.
 */
export function isCrossSite(request: { method: string; headers: Headers }) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return false;
  const site = request.headers.get('sec-fetch-site');
  if (site) return site !== 'same-origin' && site !== 'none';
  const origin = request.headers.get('origin');
  if (!origin) return false;
  return !URL.canParse(origin) || new URL(origin).host !== request.headers.get('host');
}
