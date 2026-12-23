/** @type {import('next').NextConfig} */
const allowFrame = process.env.HSEE_ALLOW_URL_SID === '1';

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
  ...(allowFrame ? [] : [
    { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
    { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
  ]),
  ...(process.env.HSEE_COOKIE_SECURE === '1'
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]
    : []),
];

const nextConfig = {
  // nodemailer is an optional dependency: kept external so the build never needs it,
  // installed only when HSEE_SMTP_URL is actually used (see src/lib/mail.ts).
  serverExternalPackages: ['better-sqlite3', 'unpdf', 'xlsx', 'nodemailer'],
  outputFileTracingRoot: process.cwd(),
  eslint: { ignoreDuringBuilds: true },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
