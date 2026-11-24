import type { ReactNode } from 'react';
import { brandStyle } from '@/lib/ui/brand';
import Sidebar from '@/app/components/Sidebar';
import MobileHeader from '@/app/components/MobileHeader';
import '@/app/ui/app-ui.css';

/** Public-site navigation shell. Booking features remain owned by their pages. */
export function PublicShell({ children }: { children: ReactNode }) {
  return (
    <div className="app-ui public-site-shell" style={brandStyle()}>
      <a href="#app-main" className="skip-link">本文へ移動</a>
      <Sidebar force />
      <MobileHeader force />
      <div id="app-main" className="public-site-content">{children}</div>
    </div>
  );
}
