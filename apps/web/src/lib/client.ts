'use client';

/** JSON helper for client components (goes through the BFF). */
export async function call<T = unknown>(
  path: string,
  init: {
    method?: string;
    headers?: Record<string, string>;
    body?: unknown;
    signal?: AbortSignal;
    timeoutMs?: number;
    redirectOn401?: boolean;
  } = {},
): Promise<T> {
  const method = (init.method ?? (init.body !== undefined ? 'POST' : 'GET')).toUpperCase();
  const defaultTimeout = path.startsWith('/api/bff/ai/') ? 65_000 : 15_000;
  const signal = init.signal ?? AbortSignal.timeout(init.timeoutMs ?? defaultTimeout);
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...init.headers },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal,
  });
  if (!res.ok) {
    const shouldRedirect = init.redirectOn401 ?? (method !== 'GET' && method !== 'HEAD');
    if (
      res.status === 401 &&
      shouldRedirect &&
      path.startsWith('/api/bff/') &&
      typeof window !== 'undefined'
    ) {
      const seg = window.location.pathname.split('/')[1];
      const locale = seg === 'es' ? 'es' : 'en';
      const next = `${window.location.pathname.replace(/^\/(en|es)(?=\/|$)/, '') || '/'}${window.location.search}`;
      if (!window.location.pathname.endsWith('/login')) {
        window.location.assign(`/${locale}/login?next=${encodeURIComponent(next)}`);
      }
    }
    const body = await res.json().catch(() => ({}));
    const message = Array.isArray(body.message) ? body.message.join(', ') : body.message;
    throw new Error(message ?? res.statusText);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}
