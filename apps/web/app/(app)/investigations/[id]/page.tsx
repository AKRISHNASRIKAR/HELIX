import Link from 'next/link';
import { notFound } from 'next/navigation';
import { StatusPill } from '@helix/ui';
import type { InvestigationStatus } from '@helix/types';
import { getInvestigation, getInvestigationTrace, isDemoMode, type InvestigationTrace } from '../../../../lib/api';
import { formatDate, formatTriggerType, isActiveStatus } from '../../../../lib/investigations';
import { buildGraphData, buildReplaySteps, formatMs } from '../../../../lib/trace';
import { Panel } from '../../../../components/panel';
import { AutoRefresh } from '../../../../components/auto-refresh';
import { EmptyState } from '../../../../components/ui';
import { BackLink } from '../../../../components/back-link';
import { CancelInvestigationButton } from './cancel-button';
import { OverviewTab, PlanAndTimeline } from './overview-tab';
import { ReplayPlayer } from './replay-player';
import { EvidenceGraph } from './evidence-graph';
import { TraceTab } from './trace-tab';
import { RunTheater } from './theater/run-theater';
import { PlayRunButton } from './theater/play-button';

/** Two views: the answer first, then everything behind it in one place. */
const TABS = [
  { key: 'overview', label: 'Answer' },
  { key: 'details', label: 'How the agents got there' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

/** The technical views folded under "How the agents got there". */
const VIEWS = [
  { key: 'steps', label: 'Plan and timeline', hint: 'Which agent did what, in order.' },
  { key: 'replay', label: 'Step-by-step replay', hint: 'Scrub through the run one event at a time.' },
  { key: 'graph', label: 'Evidence graph', hint: 'How each piece of evidence supports the root cause.' },
  { key: 'trace', label: 'Agent trace', hint: 'Context each agent received and the messages between them.' },
] as const;
type ViewKey = (typeof VIEWS)[number]['key'];

export default async function InvestigationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; view?: string; play?: string }>;
}) {
  const [{ id }, { tab, view, play }] = await Promise.all([params, searchParams]);
  const [investigation, trace] = await Promise.all([getInvestigation(id), getInvestigationTrace(id)]);

  if (!investigation) notFound();

  // Old links (?tab=replay|graph|trace) land on the matching view.
  const legacyView = VIEWS.find((v) => v.key === tab)?.key;
  const current: TabKey = legacyView ? 'details' : (TABS.find((t) => t.key === tab)?.key ?? 'overview');
  const currentView: ViewKey = legacyView ?? VIEWS.find((v) => v.key === view)?.key ?? 'steps';
  const active = isActiveStatus(investigation.status);
  const theaterOpen = play === '1';
  const canPlay = !!trace || active;
  const base = `/investigations/${investigation.id}`;
  const tabHref = (key: TabKey) => (key === 'overview' ? base : `${base}?tab=${key}`);
  const viewHref = (key: ViewKey) => `${base}?tab=details&view=${key}`;
  const playHref = current === 'overview' ? `${base}?play=1` : `${viewHref(currentView)}&play=1`;
  const confidence = investigation.overallConfidence;

  const startMs = investigation.startedAt ? new Date(investigation.startedAt).getTime() : NaN;
  const endMs = investigation.completedAt ? new Date(investigation.completedAt).getTime() : NaN;
  const duration = formatMs(endMs - startMs);
  const autonomous = String(investigation.triggerType) === 'ANOMALY_DETECTED';
  const agentCount = trace ? trace.tasks.filter((t) => t.agentType !== 'COORDINATOR').length : (investigation.tasks?.length ?? null);
  const findingCount = trace ? trace.findings.length : (investigation.findings?.length ?? null);
  const evidenceCount = trace ? trace.evidence.length : null;

  const stats = [
    {
      label: 'Confidence',
      value: confidence == null ? (active ? '...' : '-') : `${Math.round(confidence * 100)}%`,
      hint: 'overall',
    },
    { label: 'Run time', value: duration ?? (active ? 'running' : '-'), hint: 'start to finish' },
    { label: 'Agents', value: agentCount == null ? '-' : String(agentCount), hint: 'specialists briefed' },
    { label: 'Findings', value: findingCount == null ? '-' : String(findingCount), hint: 'reported' },
    { label: 'Evidence', value: evidenceCount == null ? '-' : String(evidenceCount), hint: 'items collected' },
  ];
  const timeline = [
    { label: 'Created', value: investigation.createdAt },
    { label: 'Started', value: investigation.startedAt },
    { label: 'Completed', value: investigation.completedAt },
  ];

  return (
    <main className="space-y-6">
      <BackLink href="/investigations" label="Investigations" />

      <header className="relative overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow)]">
        <div className="helix-dots pointer-events-none absolute inset-0 opacity-50" aria-hidden />
        <div className="relative flex flex-col gap-6 p-5 sm:p-7 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <StatusPill status={investigation.status as InvestigationStatus} />
              {autonomous && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--surface-2)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-primary)]">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
                    <circle cx="12" cy="12" r="3" />
                    <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
                  </svg>
                  autonomous{investigation.monitor?.name ? `, ${investigation.monitor.name}` : ''}
                </span>
              )}
              <span className="text-xs text-[var(--text-muted)]">{formatTriggerType(investigation.triggerType)}</span>
              {active && <AutoRefresh intervalMs={2000} />}
            </div>
            <h1 className="mt-3 text-2xl font-semibold leading-tight tracking-tight sm:text-4xl">{investigation.question}</h1>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              {canPlay && <PlayRunButton href={playHref} active={theaterOpen} />}
              {active && !isDemoMode() && <CancelInvestigationButton id={investigation.id} />}
            </div>
          </div>
        </div>

        <div className="relative grid grid-cols-2 gap-px border-t border-[var(--border)] bg-[var(--border)] sm:grid-cols-5">
          {stats.map((s) => (
            <div key={s.label} className="bg-[var(--surface)] px-5 py-4 last:col-span-2 sm:px-6 sm:last:col-span-1">
              <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-[var(--text-muted)]">{s.label}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl">{s.value}</p>
              <p className="text-[11px] text-[var(--text-muted)]">{s.hint}</p>
            </div>
          ))}
        </div>

        <ol className="relative flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-[var(--border)] bg-[var(--surface-2)] px-5 py-3 text-xs sm:px-7">
          {timeline.map((step, i) => (
            <li key={step.label} className="flex items-center gap-3">
              {i > 0 && <span className="h-px w-6 bg-[var(--border-strong)] sm:w-10" aria-hidden />}
              <span className={`h-2 w-2 rounded-full ${step.value ? 'bg-[var(--accent)]' : 'border border-[var(--border-strong)]'}`} aria-hidden />
              <span className="text-[var(--text-muted)]">{step.label}</span>
              <span className="tabular-nums text-[var(--text-primary)]">{formatDate(step.value)}</span>
            </li>
          ))}
          <li className="w-full break-all font-mono text-[11px] text-[var(--text-muted)] sm:ml-auto sm:w-auto" title="Investigation ID">
            {investigation.id}
          </li>
        </ol>
      </header>

      {theaterOpen &&
        (canPlay ? (
          <RunTheater key={investigation.id} trace={trace} investigationId={investigation.id} />
        ) : (
          <TraceUnavailable active={active} />
        ))}

      <nav className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0" aria-label="Investigation views">
        <ul className="flex min-w-max gap-1 border-b border-[var(--border)]">
          {TABS.map((t) => (
            <li key={t.key}>
              <Link
                href={tabHref(t.key)}
                aria-current={current === t.key ? 'page' : undefined}
                scroll={false}
                className={`-mb-px inline-block border-b-2 px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--series-1)] ${
                  current === t.key
                    ? 'border-[var(--text-primary)] font-medium text-[var(--text-primary)]'
                    : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {current === 'overview' && <OverviewTab investigation={investigation} trace={trace} />}
      {current === 'details' && (
        <div className="space-y-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <nav aria-label="Behind the answer">
              <ul className="grid grid-cols-2 gap-0.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-0.5 sm:inline-flex">
                {VIEWS.map((v) => (
                  <li key={v.key}>
                    <Link
                      href={viewHref(v.key)}
                      aria-current={currentView === v.key ? 'page' : undefined}
                      scroll={false}
                      className={`block rounded-md px-3 py-1.5 text-center text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                        currentView === v.key
                          ? 'bg-[var(--surface-2)] font-medium text-[var(--text-primary)] shadow-[var(--shadow)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {v.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <p className="text-xs text-[var(--text-muted)]">{VIEWS.find((v) => v.key === currentView)?.hint}</p>
          </div>
          {currentView === 'steps' && <PlanAndTimeline investigation={investigation} trace={trace} />}
          {currentView !== 'steps' && !trace && <TraceUnavailable active={active} />}
          {currentView === 'replay' && trace && <ReplayPlayer steps={buildReplaySteps(trace)} />}
          {currentView === 'graph' && trace && <GraphTab trace={trace} />}
          {currentView === 'trace' && trace && <TraceTab trace={trace} />}
        </div>
      )}
    </main>
  );
}

function GraphTab({ trace }: { trace: InvestigationTrace }) {
  const data = buildGraphData(trace);
  if (data.nodes.length <= 1) {
    return (
      <Panel>
        <EmptyState title="Nothing to graph yet">Evidence and findings appear here once agents report back.</EmptyState>
      </Panel>
    );
  }
  return <EvidenceGraph data={data} />;
}

function TraceUnavailable({ active }: { active: boolean }) {
  return (
    <Panel>
      <EmptyState title="Trace unavailable">
        {isDemoMode()
          ? 'Replay, the evidence graph and the agent trace are not available in demo mode.'
          : active
            ? 'The trace fills in as agents report back. This page refreshes automatically.'
            : 'Could not load the trace for this investigation. Check that the API is running and up to date.'}
      </EmptyState>
    </Panel>
  );
}
