import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/seo/site';

// Public, indexable pages on the official domain. Non-public screens (login,
// my page, admin, token links) are noindex and intentionally not listed.
// News articles are reachable from the top page and are not listed here.
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${SITE_URL}/`, changeFrequency: 'weekly', priority: 1 },
    { url: `${SITE_URL}/program`, changeFrequency: 'monthly', priority: 0.9 },
    { url: `${SITE_URL}/booking`, changeFrequency: 'daily', priority: 0.7 },
    { url: `${SITE_URL}/terms`, changeFrequency: 'yearly', priority: 0.2 },
    { url: `${SITE_URL}/privacy`, changeFrequency: 'yearly', priority: 0.2 },
    { url: `${SITE_URL}/tokushoho`, changeFrequency: 'yearly', priority: 0.2 },
  ];
}
