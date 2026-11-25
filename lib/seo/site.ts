// Site-wide SEO values. Wording is taken from the current official site
// (https://ananda-yogaschool.com/ as of 2026-11-25) - do not add new claims here.
// docs/seo-metadata.md lists the source of every value.

/** Final public origin: canonical URLs, og:url and the sitemap always use it. */
export const SITE_URL = 'https://ananda-yogaschool.com';
export const SITE_HOST = 'ananda-yogaschool.com';

/** <title> of the current top page; also the suffix of sub pages ("養成講座 | …"). */
export const SITE_TITLE = '全米ヨガアライアンスRYT200正式認定校アナンダヨガ (Ananda yoga) 前橋店';
export const SITE_NAME = 'アナンダヨガ (Ananda yoga) 前橋店';

/** meta description of the current top page. */
export const SITE_DESCRIPTION = 'インド政府公認の国際資格全米ヨガアライアンスRYT200を取得できます。E−RYT500リードトレーナー。インド修行でグルに師事し学んだヨーガの技法と哲学をお伝えしています。やさしいプラクティスから選べてヨガ初心者の方も安心。';

/** meta description of the current /program/ page (kept verbatim). */
export const PROGRAM_DESCRIPTION = '群馬県前橋市で開催する全米ヨガアライアンスRYT200ヨガ指導者養成講座。初心者の方も基礎から学べる木曜・日曜の2コースをご用意。講座内容・受講料金・開催日程をご案内します。';

/** meta keywords used on every page of the current site. */
export const SITE_KEYWORDS = ['前橋', '群馬', 'ヨガ', 'YOGA'];

export const OG_IMAGE_HOME = { url: '/og/home.png', width: 1200, height: 630, alt: SITE_TITLE };
export const OG_IMAGE_PROGRAM = { url: '/og/program.png', width: 1200, height: 630, alt: '全米ヨガアライアンス RYT200取得 ヨガ指導者養成講座 群馬・前橋開催' };

/** Facts shown on the site (footer / access section), used by JSON-LD. */
export const SITE_FACTS = {
  email: 'info@ananda-yogaschool.com',
  postalCode: '371-0831',
  region: '群馬県',
  locality: '前橋市',
  street: '小相木町327 タカゼンビル2階',
  geo: { latitude: 36.377227, longitude: 139.056983 },
  sameAs: ['https://www.instagram.com/anandayoga_maebashi/', 'https://www.facebook.com/anandayogaschool'],
} as const;

/** robots value for pages that must never appear in search results. */
export const NOINDEX = { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } } as const;
