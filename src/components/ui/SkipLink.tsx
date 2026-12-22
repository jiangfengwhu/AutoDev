import type { MouseEvent, ReactNode } from 'react';

interface SkipLinkProps {
  targetId?: string;
  children?: ReactNode;
  className?: string;
}

export function SkipLink({
  targetId = 'main-workspace',
  children = '跳转到主工作区',
  className = '',
}: SkipLinkProps) {
  const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
    const target = document.getElementById(targetId);
    if (target) {
      e.preventDefault();
      target.focus({ preventScroll: false });
      target.scrollIntoView({ block: 'nearest' });
    }
  };

  return (
    <a
      href={`#${targetId}`}
      data-testid="skip-to-main"
      onClick={handleClick}
      className={`sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:inline-flex focus:items-center focus:rounded-lg focus:bg-[#0F172A] focus:px-4 focus:py-2 focus:text-[13px] focus:font-semibold focus:text-white focus:shadow-[0_10px_28px_rgba(15,23,42,0.35)] ${className}`.trim()}
    >
      {children}
    </a>
  );
}
