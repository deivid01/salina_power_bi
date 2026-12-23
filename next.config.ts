import type { NextConfig } from 'next';
const config: NextConfig = {
  images: { unoptimized: true },
  output: 'standalone',
  outputFileTracingIncludes: {
    '/*': [`node_modules/oracledb/build/Release/*-${process.platform}-${process.arch}.node`],
  },
  serverExternalPackages: ['oracledb', 'argon2', '@prisma/client', '@prisma/adapter-pg'],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'same-origin' },
          {
            key: 'Content-Security-Policy',
            value: `default-src 'self'; script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`,
          },
        ],
      },
    ];
  },
};
export default config;
