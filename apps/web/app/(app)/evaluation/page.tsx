import { PageHeader } from '../../../components/ui';
import { Reveal } from '../../../components/motion';
import { RESULTS } from '../../../lib/evaluation';

export const metadata = { title: 'Evaluation · HELIX' };

const p1 = (x: number) => `${(x * 100).toFixed(1)}%`;

export default function EvaluationPage() {
  const root = RESULTS.standard?.[0];
  if (!root?.matrix || !root.scores) {
    return (
      <main className="space-y-6">
        <PageHeader eyebrow="Evaluation" title="Accuracy" description="No results yet. Run tests/benchmarks/report.py." />
      </main>
    );
  }
  const { tp, fp, fn, tn } = root.matrix;
  const s = root.scores;
  const total = tp + fp + fn + tn;

  const metrics = [
    { name: 'Precision', score: p1(s.precision), meaning: 'When it names a cause, how often it is right.', formula: 'TP / (TP + FP)', worked: `${tp} / ${tp + fp}` },
    { name: 'Recall', score: p1(s.recall), meaning: 'Of all planted problems, how many it found.', formula: 'TP / (TP + FN)', worked: `${tp} / ${tp + fn}` },
    { name: 'F1', score: s.f1.toFixed(2), meaning: 'One score that balances precision and recall.', formula: '2 × P × R / (P + R)', worked: `2 × ${s.precision.toFixed(3)} × ${s.recall.toFixed(3)} / ${(s.precision + s.recall).toFixed(3)}` },
    ...(s.accuracy !== undefined
      ? [{ name: 'Accuracy', score: p1(s.accuracy), meaning: 'All correct outcomes out of all cases.', formula: '(TP + TN) / all', worked: `${tp + tn} / ${total}` }]
      : []),
  ];

  const counts = [
    { k: 'TP', v: tp, label: 'found' },
    { k: 'FP', v: fp, label: 'false alarm' },
    { k: 'FN', v: fn, label: 'missed' },
    { k: 'TN', v: tn, label: 'correctly quiet' },
  ];

  return (
    <main className="space-y-6">
      <PageHeader
        eyebrow="Evaluation"
        title="How accurate HELIX is"
        description="Finding the root cause, on test cases where the right answer is known."
      />

      <Reveal>
        <section className="grid gap-3 sm:grid-cols-2">
          {metrics.map((m) => (
            <article
              key={m.name}
              className="flex flex-col rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow)]"
            >
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-sm font-medium text-[var(--text-secondary)]">{m.name}</h2>
                <p className="text-4xl font-semibold tracking-tight tabular-nums">{m.score}</p>
              </div>
              <p className="mt-3 text-sm">{m.meaning}</p>
              <div className="mt-auto pt-4">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-lg bg-[var(--surface-2)] px-3 py-2 font-mono text-xs">
                  <span className="text-[var(--text-secondary)]">{m.formula}</span>
                  <span className="tabular-nums">= {m.worked}</span>
                </div>
              </div>
            </article>
          ))}
        </section>
      </Reveal>

      <section className="rounded-2xl border border-[var(--border)] px-5 py-4">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
          {counts.map((c) => (
            <div key={c.k}>
              <dt className="text-xs text-[var(--text-muted)]">
                {c.k}, {c.label}
              </dt>
              <dd className="mt-0.5 text-xl font-semibold tabular-nums">{c.v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 border-t border-[var(--grid)] pt-3 text-xs text-[var(--text-muted)]">
          {root.cases}. Every case was made after the last change and run once.
        </p>
      </section>
    </main>
  );
}
