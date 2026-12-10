/**
 * Security headers. Every app page refuses to be shown inside another site's frame (clickjacking);
 * /api answers may be framed by our own pages only (the preview, copy editor and kit previews use
 * same-origin iframes). Routes that serve kit or copied HTML set their own sandbox CSP.
 */
const common = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path((?!api/).*)',
        headers: [...common, { key: 'X-Frame-Options', value: 'DENY' }, { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" }],
      },
      { source: '/api/:path*', headers: [...common, { key: 'X-Frame-Options', value: 'SAMEORIGIN' }] },
    ];
  },
  // The Amharic font is read from disk by the preview and publish routes.
  outputFileTracingIncludes: {
    '/api/projects/[id]/render': ['./public/fonts/noto-sans-ethiopic.woff2'],
    '/api/projects/[id]/publish': ['./public/fonts/noto-sans-ethiopic.woff2'],
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '2mb',
    },
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.supabase.co',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: '**.wordpress.com',
      },
    ],
  },
};

module.exports = nextConfig;
