import { describe, expect, it } from 'vitest';
import type { InvestigationTrace } from './api';
import { readIncidents, type Culprit } from './trace';

const ticket = (key: string, component: string, time: string, deploy: Record<string, unknown> | null, minutes: number | null) => ({
  id: key,
  data: {
    kind: 'incident_report',
    key,
    minutesAfterDeploy: minutes,
    deploy,
    ticket: {
      time,
      labels: { key, summary: `${key} summary`, priority: 'High', component, resolved_at: '2026-10-09T06:40:00Z' },
    },
  },
});

const trace = {
  evidence: [
    ticket('OPS-215', 'payments', '2026-10-08T13:25:00Z', { service: 'web-checkout', version: 'v2.14.0' }, 285),
    ticket('OPS-214', 'web-checkout', '2026-10-08T09:10:00Z', { service: 'web-checkout', version: 'v2.14.0' }, 30),
    ticket('OPS-300', 'search', '2026-10-08T11:00:00Z', null, null),
    { id: 'x', data: { kind: 'event_alignment' } },
  ],
} as unknown as InvestigationTrace;

describe('readIncidents', () => {
  it('reads incident_report evidence oldest first', () => {
    const all = readIncidents(trace);
    expect(all.map((t) => t.key)).toEqual(['OPS-214', 'OPS-300', 'OPS-215']);
    expect(all[0]).toMatchObject({
      summary: 'OPS-214 summary',
      priority: 'High',
      component: 'web-checkout',
      openedAt: '2026-10-08T09:10:00Z',
      minutesAfterDeploy: 30,
      deploy: 'web-checkout v2.14.0',
    });
  });

  it("keeps only tickets about the culprit's service", () => {
    const culprit = { service: 'web-checkout' } as Culprit;
    expect(readIncidents(trace, culprit).map((t) => t.key)).toEqual(['OPS-214', 'OPS-215']);
  });

  it('returns nothing without incident evidence', () => {
    expect(readIncidents({ evidence: [] } as unknown as InvestigationTrace)).toEqual([]);
  });
});
