import type { AnchorHTMLAttributes, ReactNode } from 'react';

/** Static-snapshot stub for next/link → plain <a>. */
export default function Link({
  href,
  children,
  scroll: _scroll,
  replace: _replace,
  prefetch: _prefetch,
  passHref: _passHref,
  ...rest
}: { href?: unknown; children?: ReactNode; scroll?: unknown; replace?: unknown; prefetch?: unknown; passHref?: unknown } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a href={String(href ?? '#')} {...rest}>{children}</a>;
}
