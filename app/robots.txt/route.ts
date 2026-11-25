import { SITE_HOST, SITE_URL } from '@/lib/seo/site';

// Host-dependent robots.txt:
//  - official domain: crawl everything except the API, announce the sitemap.
//    Pages that must stay out of search results (login, my page, admin, token
//    links) carry `noindex` themselves; they are NOT disallowed here, otherwise
//    crawlers could not see the noindex.
//  - any other host (*.vercel.app production before the domain switch, Vercel
//    Preview, localhost): disallow everything. next.config.ts also sends
//    `X-Robots-Tag: noindex` there.
export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  const host = (request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? '').split(',')[0].trim().split(':')[0].toLowerCase();
  const body = host === SITE_HOST
    ? ['User-agent: *', 'Allow: /', 'Disallow: /api/', '', `Sitemap: ${SITE_URL}/sitemap.xml`, ''].join('\n')
    : ['# Not the official site (https://ananda-yogaschool.com): do not index.', 'User-agent: *', 'Disallow: /', ''].join('\n');
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=0, s-maxage=3600' } });
}
