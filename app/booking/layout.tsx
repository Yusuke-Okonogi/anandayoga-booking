import type { ReactNode } from 'react';
import { PublicShell } from '@/app/components/ui/PublicShell';
import { publicPageMetadata } from '@/lib/seo/metadata';

// public booking calendar: indexable, canonical on the official domain
export const metadata = publicPageMetadata({ title: 'レッスン予約', description: 'アナンダヨガ (Ananda yoga) 前橋店のレッスン予約ページです。', path: '/booking' });

export default function Layout({ children }: { children: ReactNode }) {
  return <PublicShell>{children}</PublicShell>;
}
