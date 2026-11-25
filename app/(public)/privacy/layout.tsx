import type { ReactNode } from 'react';
import { publicPageMetadata } from '@/lib/seo/metadata';

export const metadata = publicPageMetadata({ title: 'プライバシーポリシー', description: 'アナンダヨガ (Ananda yoga) 前橋店のプライバシーポリシーです。', path: '/privacy' });

export default function PrivacyLayout({ children }: { children: ReactNode }) {
  return children;
}
