import type { ReactNode } from 'react';
import { PublicShell } from '@/app/components/ui/PublicShell';

export default function Layout({ children }: { children: ReactNode }) {
  return <PublicShell>{children}</PublicShell>;
}
