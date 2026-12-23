/** @type {import('next').NextConfig} */
const nextConfig = {
  // A production build writes to .next, which is the same folder `next dev`
  // is serving from — running one while the other is up replaces the dev
  // server's chunks under it and every page starts 500ing. Verification
  // builds set NEXT_DIST_DIR and stay out of its way.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Worker script and Prisma run server-side only.
  serverExternalPackages: ["@prisma/client", "@anthropic-ai/sdk", "openai", "nodemailer", "pdf-parse", "mammoth"],
};
export default nextConfig;
