import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icons';

export function AdminPageHeader({ icon, title, description }: { icon: IconName; title: string; description: ReactNode }) {
  return (
    <div className="admin-page-heading">
      <div className="admin-page-title"><Icon name={icon} size={20} /><h1>{title}</h1></div>
      <div className="admin-page-description">{description}</div>
    </div>
  );
}

export function AdminSectionHeader({ icon, title, description, action }: { icon: IconName; title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="admin-section-heading">
      <div><div className="admin-section-title"><Icon name={icon} size={18} /><h2>{title}</h2></div>{description && <p>{description}</p>}</div>
      {action}
    </div>
  );
}

type Kpi = { icon: IconName; label: string; value: ReactNode; note: ReactNode };

export function AdminKpiStrip({ items }: { items: Kpi[] }) {
  return (
    <section className="admin-kpi-strip" aria-label="主要指標">
      {items.map((item) => <div className="admin-kpi" key={item.label}>
        <div className="admin-kpi-label"><Icon name={item.icon} size={18} /><span>{item.label}</span></div>
        <div className="admin-kpi-value">{item.value}</div>
        <div className="admin-kpi-note">{item.note}</div>
      </div>)}
    </section>
  );
}
