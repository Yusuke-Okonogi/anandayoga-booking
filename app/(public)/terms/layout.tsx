import type { ReactNode } from 'react';
import { publicPageMetadata } from '@/lib/seo/metadata';

export const metadata = publicPageMetadata({ title: '利用規約', description: 'アナンダヨガ (Ananda yoga) 前橋店のウェブサイト・オンライン予約の利用規約です。', path: '/terms' });

export default function TermsLayout({ children }: { children: ReactNode }) {
  return children;
}
