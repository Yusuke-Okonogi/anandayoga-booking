/* eslint-disable @next/next/no-img-element -- microCMS resizes on its own CDN (images.microcms-assets.io); next/image would re-process it on Vercel */
import type { CSSProperties } from 'react';

const CMS_HOST = 'images.microcms-assets.io';

/** Adds microCMS image API parameters (w / fm / q), keeping any existing query. */
export function cmsImageUrl(url: string, params: Record<string, string | number>): string {
  try {
    const u = new URL(url);
    if (u.hostname !== CMS_HOST) return url;
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, String(v));
    return u.toString();
  } catch {
    return url;
  }
}

type Props = {
  src: string;
  alt: string;
  /** candidate widths in px (the browser picks one from `sizes` and the screen density) */
  widths: number[];
  sizes: string;
  /** intrinsic size from the microCMS API; reserves the space so the layout does not jump */
  width?: number;
  height?: number;
  className?: string;
  style?: CSSProperties;
  eager?: boolean;
};

/**
 * microCMS image in the size it is shown at: AVIF, then WebP, then JPEG.
 * Lazy-loaded unless `eager`. Non-microCMS URLs are rendered unchanged.
 */
export default function CmsImage({ src, alt, widths, sizes, width, height, className, style, eager = false }: Props) {
  const loading = eager ? 'eager' : 'lazy';
  let isCms = false;
  try { isCms = new URL(src).hostname === CMS_HOST; } catch { /* relative or invalid URL */ }
  if (!isCms) {
    return <img src={src} alt={alt} width={width} height={height} className={className} style={style} loading={loading} decoding="async" />;
  }
  const set = (fm: string) => widths.map((w) => `${cmsImageUrl(src, { w, fm, q: 75 })} ${w}w`).join(', ');
  const fallbackWidth = widths[Math.min(1, widths.length - 1)];
  return (
    // `contents`: the <picture> box disappears, so the <img> keeps the parent's layout (w-full / h-full)
    <picture className="contents">
      <source type="image/avif" srcSet={set('avif')} sizes={sizes} />
      <source type="image/webp" srcSet={set('webp')} sizes={sizes} />
      <img
        src={cmsImageUrl(src, { w: fallbackWidth, fm: 'jpg', q: 75 })}
        srcSet={set('jpg')}
        sizes={sizes}
        alt={alt}
        width={width}
        height={height}
        className={className}
        style={style}
        loading={loading}
        decoding="async"
      />
    </picture>
  );
}
