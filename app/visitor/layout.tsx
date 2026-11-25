import type { ReactNode } from 'react';
import { PublicShell } from '@/app/components/ui/PublicShell';
import { privatePageMetadata } from '@/lib/seo/metadata';

// token links (cancellation): never indexed
export const metadata = privatePageMetadata('ご予約のキャンセル');

export default function Layout({ children }: { children: ReactNode }) {
  return <PublicShell>{children}</PublicShell>;
}
