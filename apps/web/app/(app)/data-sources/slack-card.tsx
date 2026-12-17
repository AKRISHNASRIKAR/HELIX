import type { SlackStatus } from '../../../lib/api';
import { formatRelative } from '../../../lib/format';
import { SpotlightCard } from '../../../components/motion';
import { SOURCE_LABEL, SourceTile } from '../../../components/brand/source-icon';
import { SlackTestButton } from './slack-test-button';

type Tone = 'good' | 'bad' | 'idle';

const SCOPE_LABEL: Record<SlackStatus['scope'], string> = {
  all: 'All runs',
  autonomous: 'Monitor runs',
  off: 'None',
};

/** What the Slack card says, from the API's status. Exported for tests. */
export function slackCardState(slack: SlackStatus | null): { tone: Tone; pill: string; note: string | null } {
  if (!slack) return { tone: 'idle', pill: 'unknown', note: 'Could not read the Slack status from the API.' };
  if (!slack.configured) {
    return { tone: 'idle', pill: 'not set up', note: 'Add SLACK_WEBHOOK_URL to .env and restart HELIX.' };
  }
  const last = slack.lastDelivery;
  if (last && !last.ok) {
    return {
      tone: 'bad',
      pill: 'failing',
      note: `Last alert was not delivered${last.status ? ` (Slack answered ${last.status})` : ' (Slack unreachable)'}.`,
    };
  }
  if (!slack.enabled) return { tone: 'idle', pill: 'paused', note: 'SLACK_NOTIFY is off in .env.' };
  return { tone: 'good', pill: 'active', note: null };
}

const PILL: Record<Tone, string> = {
  good: 'bg-[var(--accent)] text-[var(--accent-contrast)]',
  bad: 'border border-[var(--status-critical)]/40 bg-[var(--anomaly-fill)] text-[var(--text-bad)]',
  idle: 'border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-secondary)]',
};

/**
 * Slack sits with the data sources: it is where HELIX sends investigation
 * results. Same card shape as a source, with a test button instead of tables.
 */
export function SlackCard({ slack }: { slack: SlackStatus | null }) {
  const s = slackCardState(slack);
  const last = slack?.lastDelivery ?? null;
  return (
    <SpotlightCard className="h-full">
      <div className="flex h-full flex-col p-5">
        <div className="flex items-start justify-between gap-3">
          <SourceTile type="SLACK" status={s.tone === 'good' ? 'CONNECTED' : s.tone === 'bad' ? 'ERROR' : undefined} />
          <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${PILL[s.tone]}`}>
            {s.tone === 'good' && <span aria-hidden>✓</span>}
            {s.pill}
          </span>
        </div>
        <h2 className="mt-4 truncate text-lg font-semibold tracking-tight">Slack</h2>
        <p className="text-xs text-[var(--text-muted)]">{SOURCE_LABEL.SLACK}</p>
        {s.note && <p className={`mt-2 text-xs ${s.tone === 'bad' ? 'text-[var(--text-bad)]' : 'text-[var(--text-secondary)]'}`}>{s.note}</p>}
        <div className="mt-auto flex items-end justify-between gap-3 pt-5">
          <div>
            <p className="text-3xl font-semibold leading-none tracking-tight">{slack ? SCOPE_LABEL[slack.scope] : '-'}</p>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">posted to the channel</p>
          </div>
          <p className="text-right text-[11px] text-[var(--text-muted)]">
            Last alert
            <span className="block text-xs text-[var(--text-secondary)]">{last ? formatRelative(last.at) : 'none yet'}</span>
          </p>
        </div>
        {slack?.configured && (
          <div className="mt-4 border-t border-[var(--grid)] pt-4">
            <SlackTestButton />
          </div>
        )}
      </div>
    </SpotlightCard>
  );
}
