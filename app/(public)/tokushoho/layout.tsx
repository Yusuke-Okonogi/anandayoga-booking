import type { ReactNode } from 'react';
import { publicPageMetadata } from '@/lib/seo/metadata';

export const metadata = publicPageMetadata({ title: '特定商取引法に基づく表記', description: 'アナンダヨガ (Ananda yoga) 前橋店の特定商取引法に基づく表記です。', path: '/tokushoho' });

export default function TokushohoLayout({ children }: { children: ReactNode }) {
  return children;
}
