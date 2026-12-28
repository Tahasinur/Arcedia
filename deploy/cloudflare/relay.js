/**
 * Cloudflare Pages: shows the website that runs on Render under the Pages address.
 *
 * Arcedia builds its pages on the server, which takes more processing than the free Cloudflare
 * plan allows per visit. Passing requests on takes almost none.
 */
export default {
  async fetch(request, env) {
    const here = new URL(request.url);
    const site = new URL(env.RENDER_SITE);
    // Only the host changes. Resolving the path against the site instead would let `//other.host`
    // choose where the request, and the key, go.
    const target = new URL(here);
    target.protocol = site.protocol;
    target.hostname = site.hostname;
    target.port = site.port;

    const headers = new Headers(request.headers);
    headers.delete('x-client-ip');
    headers.delete('x-web-key');
    headers.delete('x-relay-origin');
    if (env.WEB_PROXY_KEY) {
      headers.set('x-client-ip', request.headers.get('cf-connecting-ip') ?? '');
      headers.set('x-web-key', env.WEB_PROXY_KEY);
      // Google sign-in has to come back to the address it started from.
      headers.set('x-relay-origin', here.origin);
    }
    // The site refuses changes sent from other sites, so its own pages must look like its own.
    if (headers.get('origin') === here.origin) headers.set('origin', site.origin);
    const referer = headers.get('referer');
    if (referer === here.origin || referer?.startsWith(`${here.origin}/`)) {
      headers.set('referer', site.origin + referer.slice(here.origin.length));
    }

    let response;
    try {
      response = await fetch(new Request(target, request), { headers, redirect: 'manual' });
    } catch {
      return new Response('Arcedia is not reachable right now. Try again in a minute.', {
        status: 502,
        headers: { 'content-type': 'text/plain; charset=utf-8', 'retry-after': '60' },
      });
    }
    const location = response.headers.get('location');
    if (location !== site.origin && !location?.startsWith(`${site.origin}/`)) return response;
    const relayed = new Response(response.body, response);
    relayed.headers.set('location', here.origin + location.slice(site.origin.length));
    return relayed;
  },
};
