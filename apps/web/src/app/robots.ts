import type { MetadataRoute } from 'next';

const SITE_URL = (process.env.SITE_URL ?? 'https://arcedia.dev').replace(/\/+$/, '');

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: [
          '/en',
          '/es',
          '/en/search',
          '/es/search',
          '/en/p/',
          '/es/p/',
          '/en/s/',
          '/es/s/',
          '/en/dmca',
          '/es/dmca',
        ],
        disallow: [
          '/api/',
          '/*/admin',
          '/*/account',
          '/*/seller',
          '/*/checkout',
          '/*/pay',
          '/*/messages',
        ],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
