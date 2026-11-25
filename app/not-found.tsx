import type { Metadata } from 'next';
import Link from 'next/link';
import { NOINDEX } from '@/lib/seo/site';

// One <title> and noindex for unknown URLs (the built-in 404 adds a second title).
export const metadata: Metadata = { title: 'ページが見つかりません', robots: NOINDEX };

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-[480px] flex-col items-center justify-center bg-white px-6 py-16 text-center text-stone-800">
      <p className="text-sm font-bold tracking-widest text-[#EEA51A]">404</p>
      <h1 className="mt-2 text-xl font-bold">ページが見つかりません</h1>
      <p className="mt-4 text-sm leading-relaxed text-stone-600">お探しのページは移動または削除された可能性があります。</p>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Link href="/" className="rounded-full bg-[#EEA51A] px-6 py-3 text-sm font-bold text-white">トップページへ</Link>
        <Link href="/booking" className="rounded-full border border-stone-300 px-6 py-3 text-sm font-bold text-stone-700">レッスン予約へ</Link>
      </div>
    </main>
  );
}
