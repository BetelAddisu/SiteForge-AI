/** @type {import('next').NextConfig} */
const nextConfig = {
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
