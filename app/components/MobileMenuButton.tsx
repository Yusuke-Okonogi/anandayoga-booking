'use client';

import type { RefObject } from 'react';
import Image from 'next/image';

type MobileMenuButtonProps = {
  open: boolean;
  onToggle: () => void;
  controls: string;
  buttonRef?: RefObject<HTMLButtonElement | null>;
  placement?: 'floating' | 'program-bar';
};

/** 利用者画面・管理画面で共有するモバイル用フローティングMENUボタン。 */
export function MobileMenuButton({ open, onToggle, controls, buttonRef, placement = 'floating' }: MobileMenuButtonProps) {
  const positionClass = placement === 'program-bar'
    ? 'absolute bottom-[calc(10px+env(safe-area-inset-bottom))] left-1/2'
    : 'fixed bottom-[max(20px,env(safe-area-inset-bottom))] left-1/2';
  return (
    <>
      <style jsx global>{`
        .mobile-menu-fab { transition: transform .2s ease, background-color .2s ease, color .2s ease, border-color .2s ease; }
        .mobile-menu-fab:not(.is-open) { animation: mobile-menu-ripple 2s infinite; }
        @keyframes mobile-menu-ripple {
          0% { box-shadow: 0 0 0 0 rgba(238, 165, 26, .65); }
          70% { box-shadow: 0 0 0 14px rgba(238, 165, 26, 0); }
          100% { box-shadow: 0 0 0 0 rgba(238, 165, 26, 0); }
        }
      `}</style>
      <button
        ref={buttonRef}
        type="button"
        onClick={onToggle}
        className={`mobile-menu-fab lg:hidden ${positionClass} z-[95] flex h-16 w-16 -translate-x-1/2 flex-col items-center justify-center rounded-full border-2 shadow-lg ${open ? 'is-open border-[#383838] bg-[#252525] text-white' : 'border-[#EEA51A] bg-white text-[#b87900]'}`}
        aria-label={open ? 'メニューを閉じる' : 'メニューを開く'}
        aria-expanded={open}
        aria-controls={controls}
      >
        {open ? (
          <span className="text-xl leading-none" aria-hidden="true">×</span>
        ) : (
          <Image src="/img/icon.png" alt="" width={28} height={28} className="h-7 w-7 object-contain" />
        )}
        <span className="mt-0.5 text-[8px] font-black tracking-wide">{open ? 'CLOSE' : 'MENU'}</span>
      </button>
    </>
  );
}
