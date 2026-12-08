/** Static-snapshot stubs for next/navigation (no router at export time). */
export function usePathname(): string {
  return '/dashboard';
}

export function useSearchParams(): URLSearchParams {
  return new URLSearchParams();
}

export function useParams(): Record<string, string> {
  return {};
}

export function useRouter() {
  return {
    push(): void {},
    replace(): void {},
    back(): void {},
    forward(): void {},
    refresh(): void {},
    prefetch(): void {},
    pathname: '/dashboard',
    searchParams: new URLSearchParams(),
  };
}

export function redirect(url: string): never {
  throw new Error('redirect(' + url + ') not available in snapshot export');
}

export function notFound(): never {
  throw new Error('notFound() not available in snapshot export');
}
