'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

const PREV_KEY = 'helix:prev-path';
const CUR_KEY = 'helix:cur-path';

/** In-app pages a back button can name, by path. */
export const BACK_LABELS: Record<string, string> = {
  '/': 'Overview',
  '/data-sources': 'Data sources',
  '/investigations': 'Investigations',
  '/evaluation': 'Evaluation',
  '/agents': 'How it works',
  '/notifications': 'Notifications',
  '/monitoring': 'Monitoring',
  '/settings': 'Settings',
};

/** Where a back button should go: the page you came from if it has a name, else the fallback. */
export function resolveBack(
  prev: string | null,
  current: string,
  fallback: { href: string; label: string },
): { href: string; label: string; fromHistory: boolean } {
  if (prev) {
    const path = prev.split(/[?#]/)[0] || '/';
    const label = BACK_LABELS[path];
    if (label && path !== current) return { href: prev, label, fromHistory: true };
  }
  return { ...fallback, fromHistory: false };
}

/**
 * Remembers the previous in-app page (per tab) so back buttons can name it.
 * Mounted once in the app layout; renders nothing.
 */
export function RouteHistory() {
  const pathname = usePathname();
  useEffect(() => {
    try {
      const here = pathname + window.location.search;
      const cur = sessionStorage.getItem(CUR_KEY);
      // A reload keeps the same page: leave "previous" alone.
      if (cur && cur.split('?')[0] !== pathname) sessionStorage.setItem(PREV_KEY, cur);
      sessionStorage.setItem(CUR_KEY, here);
    } catch {
      /* storage blocked: back buttons use their fallback */
    }
  }, [pathname]);
  return null;
}

/**
 * Back button for detail and secondary pages. Names the page you came from
 * (e.g. "Notifications") and returns there through history, so filters and
 * scroll position survive; otherwise links to `href` / `label`.
 */
export function BackLink({ href, label, className = '' }: { href: string; label: string; className?: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const [target, setTarget] = useState(() => ({ href, label, fromHistory: false }));

  useEffect(() => {
    let prev: string | null = null;
    try {
      const cur = sessionStorage.getItem(CUR_KEY);
      // RouteHistory may not have run for this page yet: then "current" in storage is the page we came from.
      prev = cur && cur.split('?')[0] !== pathname ? cur : sessionStorage.getItem(PREV_KEY);
    } catch {
      prev = null;
    }
    setTarget(resolveBack(prev, pathname, { href, label }));
  }, [pathname, href, label]);

  return (
    <Link
      href={target.href}
      onClick={(e) => {
        if (target.fromHistory && window.history.length > 1 && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
          e.preventDefault();
          router.back();
        }
      }}
      className={`group inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] py-1 pl-2 pr-3 text-xs font-medium text-[var(--text-secondary)] shadow-[var(--shadow)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${className}`}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
        className="transition-transform duration-200 group-hover:-translate-x-0.5"
      >
        <path d="M19 12H5M11 18l-6-6 6-6" />
      </svg>
      {target.label}
    </Link>
  );
}
