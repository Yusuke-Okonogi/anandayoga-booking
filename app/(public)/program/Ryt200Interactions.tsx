'use client';

import { useEffect } from 'react';

declare global {
  interface Window { gtag?: (...args: unknown[]) => void }
}

/**
 * Behaviour of reference/ryt200/program-lp.js, scoped to the page wrapper:
 * - `.reveal` elements fade in when they enter the viewport
 * - `[data-modal-target]` buttons open the calendar modals; backdrop, × and Esc
 *   close them; focus returns to the button; body scroll is locked while open
 * The old script also measured the PHP site header (`--site-header-height`);
 * the app header is sticky instead; ryt200-chrome.css derives the value from it.
 */
export function Ryt200Interactions() {
  useEffect(() => {
    const root = document.getElementById('ryt200-content-wrapper');
    if (!root) return;

    const reveal = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          reveal.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -30px' });
    root.querySelectorAll('.reveal').forEach((el) => reveal.observe(el));

    let lastTrigger: HTMLElement | null = null;
    const open = (modal: HTMLElement, trigger: HTMLElement) => {
      lastTrigger = trigger;
      modal.classList.add('is-active');
      modal.setAttribute('aria-hidden', 'false');
      document.body.classList.add('is-calendar-modal-open');
      // the modal fades in from `visibility: hidden`; focusing in the same frame
      // fails (also on the PHP page), so focus the close button once it is visible
      const closeButton = modal.querySelector<HTMLElement>('.calendar-modal__close');
      requestAnimationFrame(() => setTimeout(() => closeButton?.focus(), 30));
    };
    const close = (modal: HTMLElement) => {
      modal.classList.remove('is-active');
      modal.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('is-calendar-modal-open');
      lastTrigger?.focus();
      lastTrigger = null;
    };
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      const opener = target.closest<HTMLElement>('[data-modal-target]');
      if (opener && root.contains(opener)) {
        const modal = document.getElementById(opener.dataset.modalTarget ?? '');
        if (modal) open(modal, opener);
        return;
      }
      const closer = target.closest<HTMLElement>('[data-modal-close]');
      const modal = closer?.closest<HTMLElement>('.calendar-modal');
      if (closer && modal) close(modal);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const active = root.querySelector<HTMLElement>('.calendar-modal.is-active');
      if (active) close(active);
    };
    root.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      reveal.disconnect();
      root.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('is-calendar-modal-open'); // never leave the scroll lock behind on navigation
    };
  }, []);
  return null;
}

/** Fixed side buttons of the old header.php (free consultation / LINE), incl. the LINE click event. */
export function Ryt200SideButtons() {
  return (
    <div className="fixed-side-buttons">
      <a className="side-btn side-btn--pink" href="https://docs.google.com/forms/d/e/1FAIpQLScvZKIgTpSHK9I5p7fIE4zP09jR2gLlClntVRhyyg88dnD_wA/viewform" target="_blank" rel="noopener">
        養成講座無料相談会
      </a>
      <a
        className="side-btn side-btn--line"
        href="https://lin.ee/w2ghvHk"
        target="_blank"
        rel="noopener"
        onClick={() => window.gtag?.('event', 'line_click', { event_category: 'contact', event_label: 'program_line_consult' })}
      >
        LINEで無料相談
      </a>
    </div>
  );
}
