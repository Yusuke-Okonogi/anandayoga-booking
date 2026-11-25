import type { NextConfig } from "next";

const OFFICIAL_HOST = 'ananda-yogaschool.com';

// Old PHP / WordPress URLs of https://ananda-yogaschool.com (see
// docs/seo-metadata.md). They only matter once the domain points to this app;
// on *.vercel.app nobody requests them. `{/}?` accepts the old trailing slash
// in one hop. Specific pages first, then everything else under /cms to the top.
const CMS = (path: string) => `/cms/${path}{/}?`;
const legacyRedirects = [
  { source: '/index.php', destination: '/' },
  { source: CMS('reserve'), destination: '/booking' },
  { source: CMS('booking-form'), destination: '/booking' },
  { source: CMS('booking-thanks'), destination: '/booking' },
  { source: CMS('privacy'), destination: '/privacy' },
  { source: CMS('teachers_training'), destination: '/program' },
  { source: CMS(encodeURIComponent('養成講座')), destination: '/program' },
  { source: CMS(`category/${encodeURIComponent('養成講座')}`), destination: '/program' },
  { source: CMS('trial'), destination: '/#trial' },
  { source: CMS('price'), destination: '/#price' },
  { source: CMS('access'), destination: '/#access' },
  { source: CMS('instructor'), destination: '/#instructor' },
  { source: CMS('lesson'), destination: '/#class' },
  { source: '/cms/:path*', destination: '/' },
].map((r) => ({ ...r, permanent: true }));

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || '.next',

  // Render <title>/<meta>/OGP in <head> for every client, not streamed after the
  // body: LINE / Facebook / X scrapers that do not run JavaScript must see them.
  htmlLimitedBots: /.*/,

  // The built-in trailing-slash redirect runs before custom redirects and would
  // turn the old `/cms/reserve/` into two hops. It is done below instead, after
  // the legacy rules, with the same result for every other URL (`/program/` ->
  // `/program`, 308).
  skipTrailingSlashRedirect: true,

  async redirects() {
    return [
      // www -> apex (the old site does the same); effective once both point here
      { source: '/:path*', has: [{ type: 'host', value: `www.${OFFICIAL_HOST}` }], destination: `https://${OFFICIAL_HOST}/:path*`, permanent: true },
      ...legacyRedirects,
      { source: '/:path+/', destination: '/:path+', permanent: true },
    ];
  },

  async headers() {
    return [
      // Only the official domain may be indexed. Production on *.vercel.app
      // before the domain switch, Vercel Preview and local servers send noindex
      // for every response (pages, images, files).
      { source: '/:path*', missing: [{ type: 'host', value: OFFICIAL_HOST }], headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] },
    ];
  },
};

export default nextConfig;
