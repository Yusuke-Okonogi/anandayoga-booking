const siteHeader = document.querySelector('.header');

function updateSiteHeaderHeight() {
  if (!siteHeader) return;
  document.documentElement.style.setProperty(
    '--site-header-height',
    `${Math.ceil(siteHeader.getBoundingClientRect().height)}px`
  );
}

updateSiteHeaderHeight();
window.addEventListener('load', updateSiteHeaderHeight);
window.addEventListener('resize', updateSiteHeaderHeight, { passive: true });

if (siteHeader && 'ResizeObserver' in window) {
  new ResizeObserver(updateSiteHeaderHeight).observe(siteHeader);
}

const observer = new IntersectionObserver((entries) => {
  entries.forEach((entry) => {
    if (entry.isIntersecting) {
      entry.target.classList.add('is-visible');
      observer.unobserve(entry.target);
    }
  });
}, { threshold: 0.08, rootMargin: '0px 0px -30px' });

document.querySelectorAll('.reveal').forEach((element) => observer.observe(element));

const calendarOpenButtons = document.querySelectorAll('[data-modal-target]');
const calendarModals = document.querySelectorAll('.calendar-modal');
let calendarLastTrigger = null;

function openCalendarModal(modal, trigger) {
  calendarLastTrigger = trigger;
  modal.classList.add('is-active');
  modal.setAttribute('aria-hidden', 'false');
  document.body.classList.add('is-calendar-modal-open');
  modal.querySelector('.calendar-modal__close')?.focus();
}

function closeCalendarModal(modal) {
  modal.classList.remove('is-active');
  modal.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('is-calendar-modal-open');
  calendarLastTrigger?.focus();
  calendarLastTrigger = null;
}

calendarOpenButtons.forEach((button) => {
  button.addEventListener('click', () => {
    const modal = document.getElementById(button.dataset.modalTarget);
    if (modal) openCalendarModal(modal, button);
  });
});

calendarModals.forEach((modal) => {
  modal.querySelectorAll('[data-modal-close]').forEach((button) => {
    button.addEventListener('click', () => closeCalendarModal(modal));
  });
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const activeModal = document.querySelector('.calendar-modal.is-active');
  if (activeModal) closeCalendarModal(activeModal);
});
