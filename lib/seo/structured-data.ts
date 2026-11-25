import { SITE_FACTS, SITE_NAME, SITE_URL } from './site';

// JSON-LD built only from facts that are visible on the pages themselves
// (access section, footer, /program). Keep in sync when those pages change;
// tests/seo-metadata.integration.mjs checks the key values against the HTML.

const address = {
  '@type': 'PostalAddress',
  postalCode: SITE_FACTS.postalCode,
  addressRegion: SITE_FACTS.region,
  addressLocality: SITE_FACTS.locality,
  streetAddress: SITE_FACTS.street,
  addressCountry: 'JP',
};

export const ORGANIZATION_ID = `${SITE_URL}/#organization`;

/** Top page: the studio (access section) and the website. */
export function homeStructuredData() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'LocalBusiness',
        '@id': ORGANIZATION_ID,
        name: SITE_NAME,
        url: `${SITE_URL}/`,
        logo: `${SITE_URL}/logo.png`,
        image: `${SITE_URL}/og/home.png`,
        email: SITE_FACTS.email,
        address,
        geo: { '@type': 'GeoCoordinates', ...SITE_FACTS.geo },
        sameAs: [...SITE_FACTS.sameAs],
      },
      { '@type': 'WebSite', '@id': `${SITE_URL}/#website`, url: `${SITE_URL}/`, name: SITE_NAME, inLanguage: 'ja', publisher: { '@id': ORGANIZATION_ID } },
    ],
  };
}

/** /program: the course exactly as listed on the page (2 courses, schedule, fee incl. tax). */
export const PROGRAM_COURSE = {
  name: '全米ヨガアライアンス RYT200 ヨガ指導者養成講座',
  description: 'RYT200とは、「Registered Yoga Teacher 200」の略で、全米ヨガアライアンスが認定する国際的なヨガ指導者資格です。200時間の専門トレーニングを修了することで取得でき、世界中で広く認知されています。',
  priceIncludingTax: 481800,
  courses: [
    { name: '木曜・週1回コース', startDate: '2027-05-27', endDate: '2027-12-09', schedule: '木曜 12:00〜17:00' },
    { name: '日曜・月2回コース', startDate: '2027-03-14', endDate: '2027-12-05', schedule: '日曜 10:00〜17:00' },
  ],
} as const;

export function programStructuredData() {
  const place = { '@type': 'Place', name: SITE_NAME, address };
  return {
    '@context': 'https://schema.org',
    '@type': 'Course',
    '@id': `${SITE_URL}/program#course`,
    name: PROGRAM_COURSE.name,
    description: PROGRAM_COURSE.description,
    url: `${SITE_URL}/program`,
    inLanguage: 'ja',
    provider: { '@type': 'Organization', '@id': ORGANIZATION_ID, name: SITE_NAME, sameAs: `${SITE_URL}/` },
    offers: { '@type': 'Offer', category: 'Paid', price: PROGRAM_COURSE.priceIncludingTax, priceCurrency: 'JPY', url: `${SITE_URL}/program` },
    hasCourseInstance: PROGRAM_COURSE.courses.map((c) => ({
      '@type': 'CourseInstance',
      name: c.name,
      courseMode: 'Onsite',
      startDate: c.startDate,
      endDate: c.endDate,
      description: c.schedule,
      location: place,
    })),
  };
}
