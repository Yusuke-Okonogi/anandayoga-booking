import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icons';

export function PublicPageHeader({ icon, title, description, actions }: {
  icon: IconName;
  title: string;
  description: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="public-page-heading">
      <div>
        <div className="public-page-title"><Icon name={icon} size={21} /><h1>{title}</h1></div>
        <p>{description}</p>
      </div>
      {actions && <div className="actions">{actions}</div>}
    </header>
  );
}
