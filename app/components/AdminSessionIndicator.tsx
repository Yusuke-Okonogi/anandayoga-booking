import Link from 'next/link';

type AdminSessionIndicatorProps = {
  actionLabel: string;
  actionHref?: string;
  className?: string;
};

/** 管理者ログイン状態を公開画面・管理画面で共通表示するカプセル。 */
export function AdminSessionIndicator({ actionLabel, actionHref, className = '' }: AdminSessionIndicatorProps) {
  const actionClass = 'text-xs font-bold text-white whitespace-nowrap';

  return (
    <div className={`h-11 md:h-10 w-full md:w-auto rounded-none md:rounded-full bg-[#252525] px-4 flex items-center justify-between md:justify-center gap-3 text-white shadow-none md:shadow-[0_5px_14px_rgba(0,0,0,0.18)] ${className}`}>
      <span className="flex min-w-0 items-center gap-2 whitespace-nowrap">
        <i className="h-2 w-2 shrink-0 rounded-full bg-[#E5AA38] not-italic" aria-hidden="true" />
        <span className="text-xs font-bold">管理者ログイン中</span>
      </span>
      <span className="hidden md:block h-4 w-px shrink-0 bg-[#414141]" aria-hidden="true" />
      {actionHref ? (
        <Link href={actionHref} className={`${actionClass} hover:text-[#E5AA38] transition-colors`}>{actionLabel}</Link>
      ) : (
        <span className={actionClass} aria-current="page">{actionLabel}</span>
      )}
    </div>
  );
}
