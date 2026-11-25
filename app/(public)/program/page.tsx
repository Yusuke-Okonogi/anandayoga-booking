/* eslint-disable @next/next/no-img-element -- footer images are served as on the PHP site */
import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import { Ryt200Landing } from './Ryt200Landing';
import { Ryt200Interactions, Ryt200SideButtons } from './Ryt200Interactions';
import { requestAwarePublicPageMetadata } from '@/lib/seo/metadata';
import { OG_IMAGE_PROGRAM, PROGRAM_DESCRIPTION } from '@/lib/seo/site';
import { JsonLd } from '@/lib/seo/JsonLd';
import { programStructuredData } from '@/lib/seo/structured-data';
import './ryt200-lp.generated.css';
import './ryt200-chrome.css';

// SEO as on https://ananda-yogaschool.com/program/ (index.php <head>): the
// layout template renders the same title "養成講座 | 全米…前橋店"; description
// verbatim; canonical / og:url on the official domain; RYT200 share image.
export function generateMetadata(): Promise<Metadata> {
  return requestAwarePublicPageMetadata({ title: '養成講座', description: PROGRAM_DESCRIPTION, path: '/program', image: OG_IMAGE_PROGRAM });
}

// the PHP page uses viewport-fit=cover (the side buttons respect the safe area)
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

const GA_ID = 'G-1PEJ0CZ8JH'; // the site's existing Google Analytics property (public measurement id)

export default function ProgramPage() {
  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      {/* same Google Fonts as the PHP page; only this page uses these families */}
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link
        rel="stylesheet"
        precedence="default"
        href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;500;600;700&family=Noto+Serif+JP:wght@400;500;600;700&family=Shippori+Mincho:wght@400;500;600;700&display=swap"
      />
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} strategy="afterInteractive" />
      <Script id="ryt200-gtag" strategy="afterInteractive">
        {`window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);} gtag('js', new Date()); gtag('config', '${GA_ID}');`}
      </Script>

      <JsonLd data={programStructuredData()} />
      <div id="ryt200-content-wrapper">
        <div id="ryt200-content">
          <div className="inner">
            <Ryt200Landing />
            <Ryt200SideButtons />
            <footer id="footer" className="l-footer">
              <div className="l-footer__foot">
                <div className="footer-box">
                  <p>ご不明な点はお気軽にお問い合わせください</p>
                  <div className="email">E-mail　<a href="mailto:info@ananda-yogaschool.com">info@ananda-yogaschool.com</a></div>
                </div>
                <div className="sns">
                  <a href="https://www.facebook.com/anandayogaschool" aria-label="Facebook"><img src="/program/images/sns_facebook.png" alt="" /></a>
                  <a href="https://www.instagram.com/anandayoga_maebashi/" aria-label="Instagram"><img src="/program/images/sns_instagram.png" alt="" /></a>
                </div>
                <div className="footer-logo"><img src="/img/logo_wh.png" alt="Ananda Yoga" /></div>
                <p className="c-copyright"><a href="/privacy">プライバシーポリシー</a><br />&copy; 2024 ANANDA YOGA</p>
              </div>
            </footer>
          </div>
        </div>
        <Ryt200Interactions />
      </div>
    </>
  );
}
