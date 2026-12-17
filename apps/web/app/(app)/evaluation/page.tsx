import type { ReactNode } from 'react';
import { Panel } from '../../../components/panel';
import { PageHeader } from '../../../components/ui';
import { Reveal } from '../../../components/motion';
import {
  RESULTS,
  bestForecastBaseline,
  detectionVerdict,
  pct,
  type DetectionBlock,
  type ForecastRow,
  type RootCause,
} from '../../../lib/evaluation';

export const metadata = { title: 'Evaluation · HELIX' };

const TH = 'px-3 py-2 font-medium first:pl-5 last:pr-5';
const TD = 'px-3 py-2 first:pl-5 last:pr-5';

/** `numeric` marks the right-aligned columns (index 0 is always left-aligned). */
function Table({
  head,
  children,
  min = 520,
  numeric,
  bleed = true,
}: {
  head: ReactNode[];
  children: ReactNode;
  min?: number;
  numeric?: number[];
  bleed?: boolean;
}) {
  const right = (i: number) => (numeric ? numeric.includes(i) : i > 0);
  return (
    <div className={`${bleed ? '-mx-5' : ''} overflow-x-auto`}>
      <table className="w-full text-sm" style={{ minWidth: min }}>
        <thead className="border-y border-[var(--border)] text-left text-[11px] uppercase tracking-wide text-[var(--text-muted)]">
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col" className={`${bleed ? TH : 'px-3 py-2 font-medium first:pl-0 last:pr-0'} ${right(i) ? 'text-right' : ''}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--grid)]">{children}</tbody>
      </table>
    </div>
  );
}

function Verdict({ better, children }: { better: boolean; children: ReactNode }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-2 py-0.5 text-[11px] font-medium"
      style={{ color: better ? 'var(--status-good)' : 'var(--status-serious)' }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: 'currentColor' }} aria-hidden />
      {children}
    </span>
  );
}

function Stat({ label, value, detail, verdict }: { label: string; value: string; detail: string; verdict?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-4 shadow-[var(--shadow)]">
      <p className="text-[11px] uppercase tracking-wide text-[var(--text-muted)]">{label}</p>
      <p className="mt-1.5 text-3xl font-semibold tracking-tight tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-[var(--text-secondary)]">{detail}</p>
      {verdict && <div className="mt-3">{verdict}</div>}
    </div>
  );
}

export default function EvaluationPage() {
  const { datasets, detection, forecasting, rootCause, limits, generatedAt } = RESULTS;
  const daily = detection?.find((b) => b.title.startsWith('Controlled'));
  const dailyVerdict = daily ? detectionVerdict(daily) : null;
  const retail = forecasting?.find((r) => r.series === 'UCI retail, revenue');
  const retailBest = retail ? bestForecastBaseline(retail) : null;
  const fully = rootCause?.questionModes[0];

  return (
    <main className="space-y-6">
      <PageHeader
        eyebrow="Evaluation"
        title="Accuracy"
        description="Each part of HELIX measured on public datasets, next to simple baselines."
      />

      <Reveal>
        <section className="grid gap-3 sm:grid-cols-3">
          {fully && (
            <Stat
              label="Root cause, unseen scenarios"
              value={`${fully.k}/${fully.n}`}
              detail={`incidents fully correct (${pct(fully.k, fully.n)}, 95% CI ${fully.ci}); ${fully.controlsQuiet}/${fully.controls} controls quiet`}
            />
          )}
          {dailyVerdict?.helix && dailyVerdict.best && (
            <Stat
              label="Anomaly detection"
              value={`F1 ${dailyVerdict.helix.f1.toFixed(2)}`}
              detail={`300 daily series; best baseline ${dailyVerdict.best.f1.toFixed(2)}`}
              verdict={<Verdict better={dailyVerdict.better}>{dailyVerdict.better ? 'Beats baselines' : 'Below baseline'}</Verdict>}
            />
          )}
          {retail && retailBest && (
            <Stat
              label="Forecasting, real retail"
              value={`MASE ${retail.helix.toFixed(2)}`}
              detail={`lower is better; seasonal naive ${retail.seasonalNaive.toFixed(2)}, best baseline (${retailBest.name.toLowerCase()}) ${retailBest.mase.toFixed(2)}`}
              verdict={
                <Verdict better={retail.helix < retail.seasonalNaive}>
                  {retail.helix < retail.seasonalNaive ? 'Beats seasonal naive' : 'Below seasonal naive'}
                </Verdict>
              }
            />
          )}
        </section>
      </Reveal>

      <Panel title="Datasets" subtitle="Where every number comes from">
        <Table head={['Dataset', 'Type', 'Size', 'Source', 'Licence', 'Used for']} min={760} numeric={[]}>
          {datasets.map((d) => (
            <tr key={d.name} className="align-top transition-colors hover:bg-[var(--surface-2)]">
              <td className={`${TD} font-medium`}>{d.name}</td>
              <td className={`${TD} text-xs text-[var(--text-secondary)]`}>{d.kind}</td>
              <td className={`${TD} text-xs text-[var(--text-secondary)]`}>{d.size}</td>
              <td className={`${TD} font-mono text-[11px]`}>
                {d.url ? (
                  <a href={d.url} target="_blank" rel="noreferrer" className="underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--text-primary)]">
                    {d.source}
                  </a>
                ) : (
                  <span className="text-[var(--text-secondary)]">{d.source}</span>
                )}
              </td>
              <td className={`${TD} text-xs text-[var(--text-secondary)]`}>{d.licence}</td>
              <td className={`${TD} text-xs text-[var(--text-secondary)]`}>{d.usedFor}</td>
            </tr>
          ))}
        </Table>
      </Panel>

      {rootCause && <RootCausePanel rc={rootCause} />}
      {detection && <DetectionPanel blocks={detection} />}
      {forecasting && <ForecastPanel rows={forecasting} />}

      <Panel title="Limits">
        <ul className="space-y-2 text-sm text-[var(--text-secondary)]">
          {limits.map((l) => (
            <li key={l} className="flex gap-2">
              <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[var(--text-muted)]" aria-hidden />
              {l}
            </li>
          ))}
        </ul>
      </Panel>

      <p className="text-xs text-[var(--text-muted)]">
        Generated {generatedAt} by tests/benchmarks/report.py. Full tables: docs/research/benchmark-results.md.
      </p>
    </main>
  );
}

function RootCausePanel({ rc }: { rc: RootCause }) {
  return (
    <Panel
      title="Root cause"
      subtitle={`${rc.scenarios} scenarios generated after every fix and run once. ${rc.untraced} of ${rc.numbersChecked} stated numbers not traceable to evidence.`}
    >
      <div className="mb-6 grid gap-3 sm:grid-cols-2">
        {rc.questionModes.map((q) => (
          <div key={q.label} className="rounded-lg border border-[var(--border)] px-4 py-3">
            <div className="text-xs text-[var(--text-secondary)]">{q.label}</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-xl font-semibold tabular-nums">{q.k}/{q.n}</span>
              <span className="text-xs tabular-nums text-[var(--text-muted)]">{pct(q.k, q.n)}, CI {q.ci}</span>
            </div>
            <div className="mt-1 text-xs text-[var(--text-muted)]">
              {q.controlsQuiet}/{q.controls} controls with no cause named
            </div>
          </div>
        ))}
      </div>
      <h3 className="mb-2 text-xs font-medium text-[var(--text-secondary)]">{rc.questionModes[0]?.label}, in detail</h3>
      <div className="grid gap-8 lg:grid-cols-2">
        <Table head={['Measure', 'Result', '95% CI']} min={0} bleed={false}>
          {rc.measures.map((m) => (
            <tr key={m.label}>
              <td className="py-2 pr-3">{m.label}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">
                {m.k}/{m.n} <span className="hidden font-normal text-[var(--text-muted)] sm:inline">{pct(m.k, m.n)}</span>
              </td>
              <td className="whitespace-nowrap py-2 pl-3 text-right text-xs tabular-nums text-[var(--text-secondary)]">{m.ci}</td>
            </tr>
          ))}
        </Table>
        <div className="space-y-5">
          <div>
            <h3 className="text-xs font-medium text-[var(--text-secondary)]">Fully correct, by incident type</h3>
            <ul className="mt-3 space-y-2">
              {rc.byType.map((t) => (
                <li key={t.type} className="grid grid-cols-[7.5rem_1fr_3rem] items-center gap-3 text-xs">
                  <span className="capitalize text-[var(--text-secondary)]">{t.type}</span>
                  <span className="h-1.5 overflow-hidden rounded-full bg-[var(--grid)]" aria-hidden>
                    <span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: pct(t.k, t.n) }} />
                  </span>
                  <span className="text-right tabular-nums">
                    {t.k}/{t.n}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          {rc.beforeAfter.length > 0 && (
            <div>
              <h3 className="text-xs font-medium text-[var(--text-secondary)]">Progress on sets used while building</h3>
              <ul className="mt-3 space-y-1.5 text-xs">
                {rc.beforeAfter.map((b) => (
                  <li key={b.set} className="flex justify-between gap-3">
                    <span className="text-[var(--text-secondary)]">
                      {b.set === 'holdout' ? 'Holdout, open to named day' : b.set === 'dev' ? 'Dev, round 1 fixes' : 'Test, round 1 fixes'}
                    </span>
                    <span className="tabular-nums">
                      {b.before[0]}/{b.before[1]} <span className="text-[var(--text-muted)]">to</span> {b.after[0]}/{b.after[1]}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
      <div className="mt-6">
        <h3 className="text-xs font-medium text-[var(--text-secondary)]">Remaining failure patterns</h3>
        <ul className="mt-2 divide-y divide-[var(--grid)] text-sm">
          {rc.patterns.map((p) => (
            <li key={p.label} className="flex justify-between gap-4 py-2">
              <span className="text-[var(--text-secondary)]">{p.label}</span>
              <span className="shrink-0 tabular-nums">
                {p.count} of {p.of}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}

function DetectionPanel({ blocks }: { blocks: DetectionBlock[] }) {
  return (
    <Panel title="Anomaly detection" subtitle="F1 at |score| 4, the threshold monitors alert at. Best F1 tries every threshold.">
      <div className="space-y-6">
        {blocks.map((b) => {
          const v = detectionVerdict(b);
          return (
            <div key={b.title}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium">
                  {b.title} <span className="font-normal text-[var(--text-muted)]">· {b.note}</span>
                </p>
                <Verdict better={v.better}>{v.better ? 'HELIX ahead' : 'Baseline ahead'}</Verdict>
              </div>
              <Table head={['Method', 'F1', 'Precision', 'Recall', 'Best F1']}>
                {b.rows.map((r) => (
                  <tr key={r.method} className={r.helix ? 'bg-[var(--surface-2)]' : ''}>
                    <td className={`${TD} ${r.helix ? 'font-medium' : 'text-[var(--text-secondary)]'}`}>{r.method}</td>
                    <td className={`${TD} text-right font-semibold tabular-nums`}>{r.f1.toFixed(2)}</td>
                    <td className={`${TD} text-right tabular-nums`}>{r.precision.toFixed(2)}</td>
                    <td className={`${TD} text-right tabular-nums`}>{r.recall.toFixed(2)}</td>
                    <td className={`${TD} text-right tabular-nums text-[var(--text-secondary)]`}>
                      {r.bestF1.toFixed(2)} <span className="text-[var(--text-muted)]">at {r.bestThreshold}</span>
                    </td>
                  </tr>
                ))}
              </Table>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function ForecastPanel({ rows }: { rows: ForecastRow[] }) {
  return (
    <Panel title="Forecasting" subtitle="MASE over 14-day forecasts from rolling start dates. Lower is better; under 1 beats last week's values.">
      <Table head={['Series', 'HELIX', 'Seasonal naive', 'Seasonal mean', 'Naive', '95% interval coverage']} min={640}>
        {rows.map((r) => {
          const best = bestForecastBaseline(r);
          return (
            <tr key={r.series}>
              <td className={TD}>
                {r.series}
                {!r.real && <span className="ml-2 text-[11px] text-[var(--text-muted)]">synthetic</span>}
              </td>
              <td
                className={`${TD} text-right font-semibold tabular-nums`}
                style={{ color: r.helix <= best.mase ? 'var(--status-good)' : undefined }}
              >
                {r.helix.toFixed(2)}
              </td>
              <td className={`${TD} text-right tabular-nums text-[var(--text-secondary)]`}>{r.seasonalNaive.toFixed(2)}</td>
              <td className={`${TD} text-right tabular-nums text-[var(--text-secondary)]`}>{r.seasonalMean.toFixed(2)}</td>
              <td className={`${TD} text-right tabular-nums text-[var(--text-secondary)]`}>{r.naive.toFixed(2)}</td>
              <td className={`${TD} text-right tabular-nums text-[var(--text-secondary)]`}>{Math.round(r.coverage * 100)}%</td>
            </tr>
          );
        })}
      </Table>
    </Panel>
  );
}
