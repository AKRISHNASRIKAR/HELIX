import { describe, expect, it } from 'vitest';
import { slackCardState } from '../app/(app)/data-sources/slack-card';

const base = { configured: true, enabled: true, scope: 'all' as const, lastDelivery: null };

describe('slackCardState', () => {
  it('is active when a webhook is set and alerts are on', () => {
    expect(slackCardState(base)).toEqual({ tone: 'good', pill: 'active', note: null });
  });
  it('says how to set it up when no webhook is configured', () => {
    expect(slackCardState({ ...base, configured: false, enabled: false })).toMatchObject({ tone: 'idle', pill: 'not set up' });
  });
  it('is paused when SLACK_NOTIFY is off', () => {
    expect(slackCardState({ ...base, enabled: false, scope: 'off' })).toMatchObject({ pill: 'paused' });
  });
  it('shows a failing delivery with the status Slack answered', () => {
    const s = slackCardState({ ...base, lastDelivery: { ok: false, at: '2026-12-18T00:00:00Z', status: 404 } });
    expect(s).toMatchObject({ tone: 'bad', pill: 'failing' });
    expect(s.note).toContain('404');
  });
});
