'use client';

import { useEffect } from 'react';

/**
 * Scrolls to `location.hash` once the page has actually rendered.
 *
 * Arriving from another route (e.g. the menu's "/#instructor" while on
 * /booking), Next.js looks for the anchor while app/loading.tsx is still
 * streamed in, finds nothing and leaves the page at the top. This retries
 * until the target exists, and corrects once more if images above it change
 * the layout before the user has scrolled. html's scroll-padding-top keeps
 * the target clear of the sticky mobile header.
 */
export function HashAnchorScroller() {
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const scrollToHash = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id) return;
      let tries = 0;
      const attempt = () => {
        const el = document.getElementById(id);
        if (!el) {
          if (++tries < 30) timers.push(setTimeout(attempt, 100));
          return;
        }
        el.scrollIntoView({ block: 'start' });
        const settledY = window.scrollY;
        // late-loading images above the target can push it down; fix once if the user has not scrolled meanwhile
        timers.push(setTimeout(() => {
          if (Math.abs(window.scrollY - settledY) < 2) el.scrollIntoView({ block: 'start' });
        }, 700));
      };
      requestAnimationFrame(attempt);
    };
    scrollToHash();
    window.addEventListener('hashchange', scrollToHash);
    return () => {
      window.removeEventListener('hashchange', scrollToHash);
      timers.forEach(clearTimeout);
    };
  }, []);
  return null;
}
