import type { ReactNode } from 'react';
/** Keeps public content independent from the fixed, floating navigation panel. */
export function PublicRouteFrame({ children }: { children: ReactNode }) {
  return <div>{children}</div>;
}
