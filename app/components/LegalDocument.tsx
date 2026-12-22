import type { ReactNode } from 'react';
import Link from 'next/link';

// Shared layout of the legal pages (/privacy, /terms, /tokushoho).

export const LEGAL_OPERATOR = 'メロンワークス合同会社';
export const LEGAL_EMAIL = 'info@ananda-yogaschool.com';
export const LEGAL_ADDRESS = '〒371-0831 群馬県前橋市小相木町327 タカゼンビル2階';

const LEGAL_LINKS = [
  { href: '/terms', label: '利用規約' },
  { href: '/privacy', label: 'プライバシーポリシー' },
  { href: '/tokushoho', label: '特定商取引法に基づく表記' },
];

export function LegalDocument({ title, lead, enacted, children }: { title: string; lead?: ReactNode; enacted?: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-[#F7F5F0] pt-12 pb-28 lg:pb-12 px-4 sm:px-6 lg:px-8 font-sans text-stone-700">
      <article className="max-w-3xl mx-auto bg-white p-6 sm:p-8 md:p-12 rounded-3xl shadow-sm border border-stone-200">
        <header className="text-center mb-10">
          <h1 className="text-2xl md:text-3xl font-bold text-stone-800 mb-4">{title}</h1>
          <div className="w-16 h-1 bg-[#EEA51A] mx-auto rounded-full" />
        </header>
        <div className="space-y-10 text-sm md:text-base leading-relaxed">
          {lead && <div className="space-y-3">{lead}</div>}
          {children}
          {enacted && <p className="text-right text-xs md:text-sm text-stone-500 whitespace-pre-line">{enacted}</p>}
          <nav aria-label="規約・ポリシー" className="border-t border-stone-200 pt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm">
            {LEGAL_LINKS.map((l) => <Link key={l.href} href={l.href} className="text-stone-600 hover:text-[#EEA51A] hover:underline">{l.label}</Link>)}
          </nav>
          <div className="text-center">
            <Link href="/" className="text-[#EEA51A] font-bold hover:underline">← トップページへ戻る</Link>
          </div>
        </div>
      </article>
    </div>
  );
}

export function LegalSection({ no, title, children }: { no?: number | string; title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-lg font-bold text-[#EEA51A] mb-3 flex items-center gap-2">
        {no !== undefined && <span className="bg-[#FFF8E1] min-w-6 h-6 px-1 flex items-center justify-center rounded-full text-sm shrink-0">{no}</span>}
        {title}
      </h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

export function LegalList({ items, ordered = false }: { items: ReactNode[]; ordered?: boolean }) {
  const cls = `${ordered ? 'list-decimal' : 'list-disc'} pl-6 space-y-1 text-stone-600 bg-stone-50 py-4 pr-4 rounded-xl border border-stone-100`;
  const children = items.map((item, i) => <li key={i}>{item}</li>);
  return ordered ? <ol className={cls}>{children}</ol> : <ul className={cls}>{children}</ul>;
}

export function MailLink() {
  return <a href={`mailto:${LEGAL_EMAIL}`} className="text-[#EEA51A] hover:underline break-all">{LEGAL_EMAIL}</a>;
}
