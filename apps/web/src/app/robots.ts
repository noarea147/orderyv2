import type { MetadataRoute } from 'next';
import { absoluteUrl } from '@/server/web/site';

/** robots.txt: public pages are crawlable; private areas, the API and per-table QR menus are not. */
export default function robots(): MetadataRoute.Robots {
  const production = process.env.NODE_ENV === 'production' && process.env.E2E !== '1';
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/api/files/'],
        disallow: ['/dashboard', '/admin', '/api/', '/dev/', '/q/', '/login', '/signup', '/forgot-password', '/reset-password', '/logout', '/invite/'],
      },
    ],
    sitemap: absoluteUrl('/sitemap.xml'),
    host: production ? absoluteUrl('/') : undefined,
  };
}
