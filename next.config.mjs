/** @type {import('next').NextConfig} */
const nextConfig = {
    // nodemailer is an optional dependency: kept external so the build never needs it,
  // installed only when HSEE_SMTP_URL is actually used (see src/lib/mail.ts).
  serverExternalPackages: ['better-sqlite3', 'unpdf', 'xlsx', 'nodemailer'],
  outputFileTracingRoot: process.cwd(),
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
