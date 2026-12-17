import Link from 'next/link';

export type NextStep = {
  title: string;
  detail: string;
  href: string;
  done: boolean;
};

/**
 * The four-step path a newcomer follows: connect data, ask, read the answer,
 * check accuracy. The first unfinished step is marked "Next".
 */
export function NextSteps({ steps }: { steps: NextStep[] }) {
  const next = steps.findIndex((s) => !s.done);
  return (
    <section aria-labelledby="how-it-works">
      <h2 id="how-it-works" className="sr-only">
        How it works
      </h2>
      <ol className="grid gap-px overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--border)] sm:grid-cols-2 xl:grid-cols-4">
        {steps.map((s, i) => {
          const isNext = i === next;
          return (
            <li key={s.title} className="bg-[var(--surface)]">
              <Link
                href={s.href}
                className="group flex h-full items-start gap-3 p-4 transition-colors hover:bg-[var(--surface-2)] focus-visible:bg-[var(--surface-2)] focus-visible:outline-none"
              >
                <span
                  className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold tabular-nums ${
                    isNext
                      ? 'bg-[var(--accent)] text-[var(--accent-contrast)]'
                      : s.done
                        ? 'border border-[var(--border-strong)] text-[var(--text-secondary)]'
                        : 'border border-[var(--border)] text-[var(--text-muted)]'
                  }`}
                  aria-hidden
                >
                  {s.done ? (
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12l5 5L19 7" />
                    </svg>
                  ) : (
                    i + 1
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="text-sm font-medium text-[var(--text-primary)] group-hover:underline group-hover:underline-offset-4">
                      {s.title}
                    </span>
                    {isNext && (
                      <span className="rounded-full border border-[var(--border-strong)] px-1.5 py-px text-[10px] font-medium text-[var(--text-secondary)]">
                        Next
                      </span>
                    )}
                    {s.done && <span className="sr-only">(done)</span>}
                  </span>
                  <span className="mt-0.5 block text-xs leading-snug text-[var(--text-muted)]">{s.detail}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
