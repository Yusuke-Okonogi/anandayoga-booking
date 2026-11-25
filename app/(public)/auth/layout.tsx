import type { ReactNode } from 'react';
import { privatePageMetadata } from '@/lib/seo/metadata';

// password reset link target: never indexed
export const metadata = privatePageMetadata('パスワード再設定');

export default function AuthLayout({ children }: { children: ReactNode }) {
  return children;
}
