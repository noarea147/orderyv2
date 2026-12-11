import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import createNextIntlPlugin from 'next-intl/plugin';

// Single `.env` at the repo root (see scripts/run.mjs). Loaded here too so `next` works when it is
// started directly. Existing environment variables are never overridden.
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
for (const file of [join(root, '.env.local'), join(root, '.env')]) {
  if (existsSync(file)) loadEnv({ path: file });
}

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

/** Hosts images may be served from: seed placeholders, S3/R2/MinIO public URL, local dev. */
function remotePatterns() {
  /** @type {{ protocol: string; hostname: string; port?: string }[]} */
  const patterns = [
    { protocol: 'https', hostname: 'picsum.photos' },
    { protocol: 'https', hostname: 'fastly.picsum.photos' },
    // Vercel Blob public stores (STORAGE_DRIVER=blob).
    { protocol: 'https', hostname: '*.public.blob.vercel-storage.com' },
  ];
  // Any local port, but only for development and the e2e build: in production these would let
  // `/_next/image` fetch arbitrary loopback services (blind SSRF).
  if (process.env.NODE_ENV !== 'production' || process.env.E2E === '1') {
    patterns.push({ protocol: 'http', hostname: 'localhost' }, { protocol: 'http', hostname: '127.0.0.1' });
  }
  for (const value of [process.env.S3_PUBLIC_URL, process.env.NEXT_PUBLIC_APP_URL]) {
    if (!value) continue;
    try {
      const url = new URL(value);
      // Pinned to the configured port (Next matches any port when `port` is left out).
      patterns.push({ protocol: url.protocol.replace(':', ''), hostname: url.hostname, port: url.port });
    } catch {
      // ignore malformed URLs
    }
  }
  return patterns;
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Several dev servers can run side by side from this folder with NEXT_DIST_DIR=.next-<name>.
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  // Self-contained server for the Docker image (apps/web/Dockerfile). Opt-in: tracing creates symlinks
  // that Windows refuses without admin rights, and Vercel does its own tracing.
  ...(process.env.NEXT_OUTPUT === 'standalone' ? { output: 'standalone' } : {}),
  // Workspace packages are consumed as TypeScript source.
  transpilePackages: ['@tawla/shared', '@tawla/db', '@tawla/ui', '@tawla/pdf'],
  // Node-only packages that must stay out of the server bundle.
  serverExternalPackages: [
    'pg',
    '@prisma/adapter-pg',
    '@prisma/client',
    'sharp',
    'heic-convert',
    '@react-pdf/renderer',
    'pino',
    'nodemailer',
    '@aws-sdk/client-s3',
  ],
  // Lint and type checks run as their own scripts (`pnpm lint`, `pnpm typecheck`).
  eslint: { ignoreDuringBuilds: true },
  outputFileTracingRoot: root,
  outputFileTracingIncludes: {
    // PDFs: our fonts, and the standard-font metrics pdfkit loads with a dynamic require().
    '/api/**': ['../../packages/pdf/fonts/**', '../../node_modules/pdfkit/js/standard-fonts/**'],
    // Open Graph images read the Cairo font from the same folder.
    '/v/**': ['../../packages/pdf/fonts/Cairo-*.ttf'],
  },
  images: {
    remotePatterns: remotePatterns(),
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [360, 480, 640, 828, 1080, 1400],
    imageSizes: [64, 96, 200, 320],
  },
  experimental: {
    optimizePackageImports: ['lucide-react', '@tawla/ui', '@tawla/shared'],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Permissions-Policy', value: 'camera=(self), geolocation=(self), microphone=()' },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
