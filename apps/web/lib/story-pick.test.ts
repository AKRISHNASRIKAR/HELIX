import { describe, expect, it } from 'vitest';
import { pickStoryInvestigation, rootCauseText } from './investigations';

const ROOT =
  'Root cause: Revenue dropped 38.8% on Thursday 2026-10-08 because web orders collapsed. Context: Over the 7 days ending 2026-10-14, revenue came to $194,489.75.';

function inv(id: string, question: string, summary: string | null, minutesAgo: number, extra = {}) {
  return {
    id,
    question,
    summary,
    status: 'COMPLETED',
    rootCauseFindingId: `rc-${id}`,
    triggerType: 'USER_QUESTION',
    createdAt: new Date(Date.now() - minutesAgo * 60_000),
    ...extra,
  } as never;
}

const story = { date: '2026-10-08', direction: 'drop' as const };

describe('pickStoryInvestigation', () => {
  it('skips a newer forecast question that shares the summary', () => {
    const drop = inv('drop', 'Why did revenue drop last week?', ROOT, 10);
    const forecast = inv('forecast', 'What will revenue look like next week?', ROOT, 1);
    expect(pickStoryInvestigation([forecast, drop], story)).toBe(drop);
  });

  it('prefers a revenue question over a newer question about another metric', () => {
    const refunds = inv(
      'refunds',
      'Why did refunds spike?',
      'Root cause: Refunds spiked on Thursday 2026-10-08 (37 against 8); revenue dropped 38.8% the same day.',
      1,
    );
    const drop = inv('drop', 'Why did revenue drop last week?', ROOT, 10);
    expect(pickStoryInvestigation([refunds, drop], story)).toBe(drop);
  });

  it('returns null rather than an unrelated investigation', () => {
    const other = inv('other', 'Why did revenue spike on October 2?', 'Root cause: Revenue spiked 29.8% on Friday 2026-10-02.', 1);
    const failed = inv('failed', 'Why did revenue drop last week?', ROOT, 5, { status: 'FAILED' });
    const noRoot = inv('noroot', 'Why did revenue drop last week?', ROOT, 5, { rootCauseFindingId: null });
    expect(pickStoryInvestigation([other, failed, noRoot], story)).toBeNull();
  });

  it('accepts a monitor-triggered investigation about the day', () => {
    const monitor = inv(
      'monitor',
      'Investigate the 38.8% drop in Daily revenue detected on Thursday 2026-10-08',
      ROOT,
      3,
      { triggerType: 'ANOMALY_DETECTED' },
    );
    expect(pickStoryInvestigation([monitor], story)).toBe(monitor);
  });
});

describe('rootCauseText', () => {
  it('reads the root-cause sentence without the context', () => {
    expect(rootCauseText(ROOT)).toBe('Revenue dropped 38.8% on Thursday 2026-10-08 because web orders collapsed.');
    expect(rootCauseText(null)).toBe('');
  });
});
