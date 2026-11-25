import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { NOINDEX, OG_IMAGE_HOME, SITE_DESCRIPTION, SITE_NAME, SITE_TITLE } from './site';

type OgImage = { url: string; width: number; height: number; alt: string };

/**
 * Complete metadata for a public page. Next.js replaces top-level keys
 * (openGraph, twitter, alternates) instead of merging them, so every page gets
 * the full set here - nothing is inherited half-way.
 *  - title: page title; the layout template appends " | <site title>".
 *    Pass `absoluteTitle` for the top page (no suffix).
 *  - path: canonical path on the official domain (no trailing slash).
 */
export function publicPageMetadata(opts: { title?: string; absoluteTitle?: string; description?: string; path: string; image?: OgImage; type?: 'website' | 'article' }): Metadata {
  const fullTitle = opts.absoluteTitle ?? (opts.title ? `${opts.title} | ${SITE_TITLE}` : SITE_TITLE);
  const description = opts.description ?? SITE_DESCRIPTION;
  const image = opts.image ?? OG_IMAGE_HOME;
  return {
    title: opts.absoluteTitle ? { absolute: opts.absoluteTitle } : opts.title,
    description,
    alternates: { canonical: opts.path },
    openGraph: { type: opts.type ?? 'website', locale: 'ja_JP', siteName: SITE_NAME, url: opts.path, title: fullTitle, description, images: [image] },
    twitter: { card: 'summary_large_image', title: fullTitle, description, images: [image.url] },
  };
}

/** Use the request origin only for share images. Canonical and og:url remain
 * on the official origin through metadataBase, while Vercel preview/temporary
 * domains can fetch the image they advertise before the DNS switch. */
export async function requestAwarePublicPageMetadata(opts: { title?: string; absoluteTitle?: string; description?: string; path: string; image?: OgImage; type?: 'website' | 'article' }): Promise<Metadata> {
  const requestHeaders = await headers();
  const forwardedHost = requestHeaders.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || requestHeaders.get('host');
  const isHttpsHost = host === 'ananda-yogaschool.com' || host?.endsWith('.vercel.app');
  const forwardedProto = requestHeaders.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const protocol = isHttpsHost ? 'https' : (forwardedProto || 'http');
  const image = opts.image ?? OG_IMAGE_HOME;
  const requestImage = host ? { ...image, url: `${protocol}://${host}${image.url}` } : image;
  return publicPageMetadata({ ...opts, image: requestImage });
}

/** Metadata for screens that must not be indexed (login, my page, admin, tokens). */
export function privatePageMetadata(title: string): Metadata {
  return { title, robots: NOINDEX };
}
