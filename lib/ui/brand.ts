import type { CSSProperties } from 'react';

/**
 * Studio branding. Everything studio-specific lives here so the same UI can be
 * re-used for another studio by swapping this object (name, logo mark, accent).
 * Base colours (greys, borders, status colours) are neutral and live in
 * app/ui/app-ui.css.
 */
export type BrandConfig = {
  name: string;
  shortName: string;
  logoText: string;
  homeUrl: string;
  fontFamily: string;
  colors: {
    /** Main accent: primary CTA, selected state, small accents only. */
    primary: string;
    /** Darker accent for text / icons on light backgrounds (AA contrast). */
    primaryStrong: string;
    /** Very light accent for selected rows / soft highlights. */
    primarySoft: string;
    /** Text colour on top of `primary`. */
    onPrimary: string;
  };
  features: {
    /** Optional legacy QR reception screen. Kept for studios that need it. */
    enableQrCheckin: boolean;
    /** Member QR card shown on My Page. */
    enableMemberQrCard: boolean;
  };
};

export const defaultBrand: BrandConfig = {
  name: 'Ananda Yoga Studio',
  shortName: 'Ananda',
  logoText: 'A',
  homeUrl: '/',
  fontFamily: 'Inter, "Noto Sans JP", system-ui, sans-serif',
  colors: {
    primary: '#e9a321',
    primaryStrong: '#93600a',
    primarySoft: '#fbf3df',
    onPrimary: '#2a1f08',
  },
  features: {
    enableQrCheckin: false,
    enableMemberQrCard: false,
  },
};

/** CSS custom properties consumed by app/ui/app-ui.css. */
export function brandStyle(brand: BrandConfig = defaultBrand): CSSProperties {
  return {
    '--brand-font': brand.fontFamily,
    '--brand-primary': brand.colors.primary,
    '--brand-primary-strong': brand.colors.primaryStrong,
    '--brand-primary-soft': brand.colors.primarySoft,
    '--brand-on-primary': brand.colors.onPrimary,
  } as CSSProperties;
}
