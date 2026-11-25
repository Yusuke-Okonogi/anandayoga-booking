import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { brandStyle } from '@/lib/ui/brand';
import { privatePageMetadata } from '@/lib/seo/metadata';

export const metadata = privatePageMetadata('UIプレビュー');
import '@/app/ui/app-ui.css';
import './preview.css';

export const dynamic = 'force-dynamic';

// Development-only static previews. They reuse the production components and
// tokens; the sample data in these pages never reaches the real screens.
export default function UiPreviewLayout({ children }: { children: ReactNode }) {
  if (process.env.NODE_ENV !== 'development') notFound();
  return (
    <div className="ui-preview app-ui" style={brandStyle()}>
      <a href="#preview-main" className="skip-link">本文へ移動</a>
      <div className="preview-banner"><span className="preview-dot" />開発環境限定 UI PREVIEW — 実データ・実操作は使用していません</div>
      {children}
    </div>
  );
}
