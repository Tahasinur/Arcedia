import type { MetadataRoute } from 'next';
import { GATEWAY_URL } from '@/lib/gateway';

const SITE_URL = (process.env.SITE_URL ?? 'https://arcedia.dev').replace(/\/+$/, '');

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const staticPaths = ['', '/search', '/sell', '/privacy', '/dmca'];
  const entries: MetadataRoute.Sitemap = [];
  for (const locale of ['en', 'es']) {
    for (const p of staticPaths) {
      entries.push({
        url: `${SITE_URL}/${locale}${p}`,
        lastModified: now,
        changeFrequency: p === '' || p === '/search' ? 'daily' : 'monthly',
        priority: p === '' ? 1 : 0.7,
      });
    }
  }

  try {
    const [productsRes, storesRes] = await Promise.all([
      fetch(`${GATEWAY_URL}/api/products?limit=48`, { signal: AbortSignal.timeout(4000) }),
      fetch(`${GATEWAY_URL}/api/stores?limit=100`, { signal: AbortSignal.timeout(4000) }),
    ]);
    if (productsRes.ok) {
      const data = (await productsRes.json()) as { items?: { slug: string }[] };
      for (const item of data.items ?? []) {
        for (const locale of ['en', 'es']) {
          entries.push({
            url: `${SITE_URL}/${locale}/p/${item.slug}`,
            lastModified: now,
            changeFrequency: 'weekly',
            priority: 0.8,
          });
        }
      }
    }
    if (storesRes.ok) {
      const stores = (await storesRes.json()) as { slug: string }[];
      for (const store of stores ?? []) {
        for (const locale of ['en', 'es']) {
          entries.push({
            url: `${SITE_URL}/${locale}/s/${store.slug}`,
            lastModified: now,
            changeFrequency: 'weekly',
            priority: 0.7,
          });
        }
      }
    }
  } catch {
    // Graceful fallback to static entries if gateway is offline during build/crawl.
  }
  return entries;
}
