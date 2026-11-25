import type { ReactNode } from 'react';
import { PublicShell } from '@/app/components/ui/PublicShell';
import { privatePageMetadata } from '@/lib/seo/metadata';

export const metadata = privatePageMetadata('ログイン');

export default function Layout({ children }: { children: ReactNode }) {
  return <PublicShell>{children}</PublicShell>;
}
