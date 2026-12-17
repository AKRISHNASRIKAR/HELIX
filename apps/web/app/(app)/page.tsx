import Link from 'next/link';
import { StatusPill } from '@helix/ui';
import {
  getAgents,
  getAnomalies,
  getApiHealth,
  getDashboardSummary,
  getDataSources,
  getInvestigation,
  getInvestigationTrace,
  getInvestigations,
  getMe,
  getOverview,
  getRevenue,
  getThroughput,
} from '../../lib/api';
import { countActive, formatDuration, formatTriggerType, pickStoryInvestigation } from '../../lib/investigations';
import { formatDelta, formatRelative, formatUtcDay } from '../../lib/format';
import { culpritChange, readCulprit } from '../../lib/trace';
import { Panel, SeverityBadge } from '../../components/panel';
import { AnomalyHeatmap, SegmentBars, ThroughputChart } from '../../components/charts';
import { RevenueChart } from '../../components/revenue-chart';
import { EmptyState, buttonClass, linkClass } from '../../components/ui';
import { LiveDot, Reveal, Stagger } from '../../components/motion';
import { DashboardHero, type HeroInvestigation } from '../../components/dashboard/hero';
import { KpiCard } from '../../components/dashboard/kpi-card';
import { DropBreakdown } from '../../components/dashboard/drop-breakdown';
import { AgentFleet } from '../../components/dashboard/agent-fleet';
import { ChannelMix } from '../../components/dashboard/channel-mix';
import { storyBecause, storyWhy } from '../../components/dashboard/story';
import { NextSteps, type NextStep } from '../../components/dashboard/next-steps';

const DONE = new Set(['COMPLETED', 'PARTIALLY_COMPLETED']);

export default async function DashboardPage() {
  const [
    health,
    investigations,
    overview,
    revenue,
    anomalies,
    throughput,
    agents,
    sources,
    summary,
    me,
  ] = await Promise.all([
    getApiHealth(),
    getInvestigations(),
    getOverview(),
    getRevenue(),
    getAnomalies(),
    getThroughput(),
    getAgents(),
    getDataSources(),
    getDashboardSummary(),
    getMe(),
  ]);
  const story = revenue?.story ?? null;

  const byNewest = [...investigations].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
  const recent = byNewest.slice(0, 6);

  // With a headline story, link only an investigation whose root cause explains that
  // day's move (never a forecast or an unrelated question); without one, the latest
  // finished investigation with a root cause.
  const solved = byNewest.filter((i) => DONE.has(i.status) && i.rootCauseFindingId);
  const pick = story ? pickStoryInvestigation(investigations, story) : (solved[0] ?? null);
  // The trace carries the culprit ("Caused by carla.m"); fail soft so the hero never waits on it.
  const [detail, heroTrace] = pick
    ? await Promise.all([getInvestigation(pick.id), getInvestigationTrace(pick.id).catch(() => null)])
    : [null, null];
  const culprit = (() => {
    try {
      return heroTrace ? readCulprit(heroTrace) : null;
    } catch {
      return null;
    }
  })();
  const heroInvestigation: HeroInvestigation | null =
    pick && detail
      ? {
          id: pick.id,
          question: pick.question,
          confidence: pick.overallConfidence ?? null,
          why: storyWhy(detail),
          because: storyBecause(detail),
          duration: formatDuration(pick.startedAt, pick.completedAt),
          agents: new Set(
            (detail.plan?.steps ?? []).map((s) => s.agentType).filter((a) => a !== 'COORDINATOR'),
          ).size || null,
          culprit:
            culprit && culprit.author
              ? { handle: culprit.author, change: culpritChange(culprit), firstStep: culprit.fixPlan?.steps[0]?.title ?? null }
              : null,
        }
      : null;

  const connected = health?.status === 'ok';
  const activeCount = summary?.activeInvestigations ?? countActive(investigations);
  const connectedSources =
    summary?.connectedDataSources ?? sources?.filter((s) => s.status === 'CONNECTED').length ?? 0;
  const totalInvestigations = summary?.totalInvestigations ?? investigations.length;
  const firstName = me?.user.name.split(/\s+/)[0];
  const seriesEnd = revenue?.source?.seriesEnd ?? overview?.source?.seriesEnd ?? null;
  const flaggedDays = revenue?.series.filter((p) => p.isAnomaly).length ?? 0;

  const steps: NextStep[] = [
    {
      title: 'Connect your data',
      detail: connectedSources
        ? `${connectedSources} source${connectedSources === 1 ? '' : 's'} connected`
        : 'Upload a CSV or connect a database.',
      href: connectedSources ? '/data-sources' : '/data-sources/new',
      done: connectedSources > 0,
    },
    {
      title: 'Ask a question',
      detail: 'For example, “Why did revenue drop last week?”',
      href: '/investigations#new',
      done: totalInvestigations > 0,
    },
    {
      title: 'Read the root cause',
      detail: pick ? 'See what broke, who changed it and what to do.' : 'The agents find the cause and suggest a fix.',
      href: pick ? `/investigations/${pick.id}` : '/investigations',
      done: pick != null,
    },
    {
      title: 'Check accuracy',
      detail: 'How often HELIX is right on public datasets.',
      href: '/evaluation',
      done: false,
    },
  ];

  return (
    <main className="space-y-6">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {!connected && (
          <span className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-bad)]">
            <LiveDot tone="bad" />
            API unreachable
          </span>
        )}
        <Link href="/investigations#new" className={buttonClass('primary')}>
          + New investigation
        </Link>
      </div>

      <DashboardHero
        firstName={firstName}
        story={story}
        investigation={heroInvestigation}
        sourceName={revenue?.source?.dataSourceName ?? null}
        seriesEnd={seriesEnd}
        stats={[
          { label: 'Investigations', value: totalInvestigations },
          { label: 'Running now', value: activeCount },
          { label: 'Anomalies', value: anomalies?.items.length ?? 0 },
        ]}
      />

      <NextSteps steps={steps} />

      {!overview && !revenue && !anomalies && (
        <Panel title="Metrics and anomalies" subtitle="Revenue, expected band, anomaly heatmap">
          <EmptyState title="No metrics yet" action={{ href: '/data-sources/new', label: 'Connect a data source' }}>
            Connect a CSV or Postgres table with a date and an amount column (an orders table works best) and HELIX
            charts revenue, orders and refunds here, with anomalies flagged.
          </EmptyState>
        </Panel>
      )}

      {overview && overview.kpis.length > 0 && (
        <Stagger className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" step={0.08}>
          {overview.kpis.map((k, i) => (
            <KpiCard
              key={k.key}
              kpi={k}
              index={i}
              caption={
                overview.window
                  ? `${formatUtcDay(overview.window.currentStart).replace(/, \d{4}$/, '')} to ${formatUtcDay(overview.window.currentEnd).replace(/, \d{4}$/, '')}, vs the 30 days before`
                  : undefined
              }
            />
          ))}
        </Stagger>
      )}

      {revenue && revenue.series.length > 1 && (
        <section className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Reveal className={story && story.slices.length ? 'xl:col-span-2' : 'xl:col-span-3'}>
            <Panel
              className="h-full"
              title="Revenue vs expected"
              subtitle={`Daily, ${revenue.series.length} days${flaggedDays ? `, ${flaggedDays} day${flaggedDays === 1 ? '' : 's'} flagged` : ''}. Grey band: the range the anomaly detector treats as normal.`}
              action={
                revenue.projectionMape != null ? (
                  <span className="whitespace-nowrap text-[11px] text-[var(--text-muted)]">
                    14-day forecast, backtest error {revenue.projectionMape.toFixed(1)}%
                  </span>
                ) : undefined
              }
            >
              <RevenueChart data={revenue.series} projection={revenue.projection} highlightDate={story?.date ?? null}
                highlightDeltaPercent={story?.deltaPercent ?? null}
              />
            </Panel>
          </Reveal>
          {story && story.slices.length > 0 && (
            <Reveal delay={0.1}>
              <Panel
                className="h-full"
                title={`Where it broke on ${story.weekday}`}
                subtitle={`${formatUtcDay(story.date)}: each ${story.dimension ?? 'slice'} against a normal ${story.weekday}`}
              >
                <DropBreakdown story={story} />
              </Panel>
            </Reveal>
          )}
        </section>
      )}

      <Reveal>
      <Panel className="!p-0">
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <h2 className="text-sm font-semibold">Recent investigations</h2>
          <Link href="/investigations" className={`text-xs font-medium ${linkClass}`}>
            View all →
          </Link>
        </div>
        {recent.length === 0 ? (
          <EmptyState title="No investigations yet" action={{ href: '/investigations#new', label: 'Ask a question' }}>
            Ask HELIX why a metric moved and watch the agents work through it.
          </EmptyState>
        ) : (
          <Stagger as="ul" className="divide-y divide-[var(--grid)] border-t border-[var(--grid)]" step={0.06}>
            {recent.map((inv) => (
              <Link
                key={inv.id}
                href={`/investigations/${inv.id}`}
                className="group flex items-center justify-between gap-4 px-5 py-3 transition-colors hover:bg-[var(--surface-2)] focus-visible:bg-[var(--surface-2)] focus-visible:outline-none"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium group-hover:underline">{inv.question}</p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    {formatTriggerType(inv.triggerType)} · {formatRelative(String(inv.createdAt))}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  {inv.overallConfidence != null && (
                    <span className="hidden items-center gap-2 sm:inline-flex">
                      <span className="h-1 w-14 overflow-hidden rounded-full bg-[var(--grid)]">
                        <span
                          className="block h-full rounded-full bg-[var(--series-1)]"
                          style={{ width: `${Math.round(inv.overallConfidence * 100)}%` }}
                        />
                      </span>
                      <span className="text-xs tabular-nums text-[var(--text-secondary)]">
                        {Math.round(inv.overallConfidence * 100)}%
                      </span>
                    </span>
                  )}
                  <StatusPill status={inv.status} />
                </div>
              </Link>
            ))}
          </Stagger>
        )}
      </Panel>
      </Reveal>

      {(anomalies || throughput || (revenue && revenue.bySegment.length > 0) || agents) && (
        <details className="group space-y-4">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-5 py-4 transition-colors hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] [&::-webkit-details-marker]:hidden">
            <span>
              <span className="block text-sm font-semibold">More charts</span>
              <span className="block text-xs text-[var(--text-muted)]">Anomaly heatmap, flagged days, revenue by channel, agent activity</span>
            </span>
            <span className="text-xs text-[var(--text-muted)] transition-transform group-open:rotate-180" aria-hidden>
              ▾
            </span>
          </summary>
          <div className="mt-4 space-y-4">
          {anomalies && (
            <section className="grid grid-cols-1 gap-4 xl:grid-cols-3">
              <Reveal className="xl:col-span-2">
                <Panel
                  className="h-full"
                  title="Anomaly heatmap"
                  subtitle={`How unusual each day was, by metric, last ${anomalies.heatmap.days.length} days`}
                >
                  {anomalies.heatmap.metrics.length ? (
                    <AnomalyHeatmap {...anomalies.heatmap} threshold={anomalies.threshold ?? 3} highlightDay={story?.date ?? null} />
                  ) : (
                    <EmptyState title="Nothing scored yet">Anomaly scores appear once the data has enough history.</EmptyState>
                  )}
                </Panel>
              </Reveal>
              <Reveal delay={0.1}>
                <Panel
                  className="h-full"
                  title="Flagged anomalies"
                  action={<span className="text-xs tabular-nums text-[var(--text-muted)]">{anomalies.items.length} flagged</span>}
                >
                  {anomalies.items.length === 0 ? (
                    <EmptyState title="All quiet">No metric moved outside its normal range.</EmptyState>
                  ) : (
                    <Stagger as="ul" className="-my-2 max-h-[300px] divide-y divide-[var(--grid)] overflow-y-auto pr-1" step={0.05}>
                      {anomalies.items.slice(0, 10).map((a) => (
                        <div key={a.id} className="flex items-center justify-between gap-3 py-2.5">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">{a.metric}</p>
                            <p className="mt-0.5 flex items-center gap-2 text-xs text-[var(--text-muted)]">
                              <SeverityBadge severity={a.severity} /> · <span className="truncate">{a.segment}</span>
                            </p>
                          </div>
                          <div className="text-right">
                            <p
                              className={`text-sm font-semibold tabular-nums ${
                                a.severity === 'critical' || a.change < 0 ? 'text-[var(--text-bad)]' : 'text-[var(--text-primary)]'
                              }`}
                            >
                              {formatDelta(a.change)}
                            </p>
                            <p className="text-[11px] text-[var(--text-muted)]">{formatUtcDay(a.date ?? a.detectedAt)}</p>
                          </div>
                        </div>
                      ))}
                    </Stagger>
                  )}
                </Panel>
              </Reveal>
            </section>
          )}

          <section className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            {throughput && (
              <Reveal>
                <Panel className="h-full" title="Investigations per day" subtitle="Last 14 days, by what started them">
                  <ThroughputChart data={throughput} />
                </Panel>
              </Reveal>
            )}
            {revenue && revenue.bySegment.length > 0 && (
              <Reveal delay={0.08}>
                <Panel
                  className="h-full"
                  title={`Revenue by ${revenue.segmentColumn ?? 'segment'}`}
                  subtitle="Last 30 days vs the 30 days before"
                >
                  {revenue.channelMix.length > 0 && (
                    <div className="mb-6">
                      <ChannelMix data={revenue.channelMix} />
                    </div>
                  )}
                  <SegmentBars data={revenue.bySegment} />
                </Panel>
              </Reveal>
            )}
            {agents && (
              <Reveal delay={0.16}>
                <Panel
                  className="h-full"
                  title="Agent fleet"
                  subtitle={agents.length ? `${agents.length} agents, ${agents.filter((a) => a.status === 'BUSY').length} busy` : undefined}
                  action={
                    <Link href="/agents" className={`text-xs font-medium ${linkClass}`}>
                      Registry →
                    </Link>
                  }
                >
                  {agents.length === 0 ? (
                    <EmptyState title="No agents registered">The agent runtime has not reported any agents yet.</EmptyState>
                  ) : (
                    <AgentFleet agents={agents} />
                  )}
                </Panel>
              </Reveal>
            )}
          </section>

          </div>
        </details>
      )}
    </main>
  );
}
