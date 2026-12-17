import type { Investigation } from '@helix/contracts';
import { InvestigationStatus } from '@helix/types';
import type {
  InvestigationDetail,
  InvestigationRecommendation,
  InvestigationTask,
} from './api';

/** Statuses where the investigation is still open, i.e. not in a terminal state. */
const ACTIVE_STATUSES = new Set<InvestigationStatus>([
  InvestigationStatus.PENDING,
  InvestigationStatus.PLANNING,
  InvestigationStatus.IN_PROGRESS,
  InvestigationStatus.AWAITING_EVIDENCE,
]);

export function isActiveStatus(status: string): boolean {
  return ACTIVE_STATUSES.has(status as InvestigationStatus);
}

export function isActive(investigation: Pick<Investigation, 'status'>): boolean {
  return isActiveStatus(investigation.status);
}

export function countActive(investigations: Investigation[]): number {
  return investigations.filter(isActive).length;
}

/** Formats an API timestamp (Date or ISO string over the wire) for display. */
export function formatDate(value: Date | string | null | undefined): string {
  if (!value) return '-';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatTriggerType(triggerType: string): string {
  return triggerType.replace(/_/g, ' ').toLowerCase();
}

/** Recommendation headline: the API's `title`, or `action` on demo fixtures. */
export function recommendationTitle(r: InvestigationRecommendation): string {
  return r.title ?? r.action ?? 'Untitled recommendation';
}

export interface PlanStepView {
  key: string;
  order: number;
  agentType: string;
  objective: string;
  dependsOn: number[];
  task: InvestigationTask | null;
}

/**
 * Joins persisted plan steps with the agent task that executed each one.
 * Prefers the persisted `steps` (they carry ids that tasks reference) and
 * falls back to the plan JSON when the trail hasn't been written yet.
 */
export function joinStepsWithTasks(detail: InvestigationDetail): PlanStepView[] {
  const tasks = detail.tasks ?? [];
  const steps = detail.steps?.length ? detail.steps : null;
  if (steps) {
    return [...steps]
      .sort((a, b) => a.order - b.order)
      .map((s) => ({
        key: s.id,
        order: s.order,
        agentType: s.agentType,
        objective: s.objective,
        dependsOn: s.dependsOn ?? [],
        task: tasks.find((t) => t.investigationStepId === s.id) ?? null,
      }));
  }
  return [...(detail.plan?.steps ?? [])]
    .sort((a, b) => a.order - b.order)
    .map((s) => ({
      key: `plan-${s.order}`,
      order: s.order,
      agentType: s.agentType,
      objective: s.objective,
      dependsOn: s.dependsOn ?? [],
      task: null,
    }));
}

/** Human duration between two timestamps, e.g. "42s", "3m 05s", "1h 12m". */
export function formatDuration(
  start: Date | string | null | undefined,
  end: Date | string | null | undefined,
): string | null {
  if (!start || !end) return null;
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  const secs = Math.round(ms / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ${String(secs % 60).padStart(2, '0')}s`;
  return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
}

/** "task.failed" -> "Task failed". */
export function formatEventType(type: string): string {
  const words = type.replace(/[._]/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

type StoryCandidate = Pick<
  Investigation,
  'id' | 'question' | 'summary' | 'status' | 'rootCauseFindingId' | 'createdAt' | 'triggerType'
>;

const FORWARD_LOOKING = /\b(will|forecast\w*|predict\w*|projection|outlook|upcoming|next\s+(week|month|quarter|year))\b/i;
const ASKS_WHY = /\b(why|cause[ds]?|explain\w*|reason\w*|root)\b|what happened|went wrong/i;
const DIRECTION_WORDS: Record<'drop' | 'spike', RegExp> = {
  drop: /\b(drop\w*|fell|fall\w*|declin\w*|decreas\w*|down|dip\w*|plung\w*|slump\w*|collaps\w*)\b/i,
  spike: /\b(spik\w*|rose|rise|rising|jump\w*|increas\w*|surg\w*|soar\w*|grew|grow\w*)\b/i,
};

/** The root-cause sentence of an investigation summary ("Root cause: ... Context: ..."). */
export function rootCauseText(summary: string | null | undefined): string {
  if (!summary) return '';
  const match = /Root cause:\s*([\s\S]*?)(?:\s+Context:|$)/.exec(summary);
  return (match?.[1] ?? summary).trim();
}

/**
 * The investigation the dashboard's headline story should link to: a finished
 * one whose root cause is about the story's day, metric and direction. Forecast
 * questions ("What will revenue look like next week?") never qualify, even when
 * their summary mentions the day. Prefers a question that asks why the metric
 * moved, then the newest. Returns null when nothing matches, so the dashboard
 * never pairs the story with an unrelated investigation.
 */
export function pickStoryInvestigation<T extends StoryCandidate>(
  investigations: T[],
  story: { date: string; direction: 'drop' | 'spike' },
  metricWords: RegExp = /\b(revenue|sales|gmv|income)\b/i,
): T | null {
  const done = new Set(['COMPLETED', 'PARTIALLY_COMPLETED']);
  const scored = investigations
    .filter((i) => done.has(String(i.status)) && i.rootCauseFindingId)
    .filter((i) => {
      const asksWhy = ASKS_WHY.test(i.question);
      return asksWhy || !FORWARD_LOOKING.test(i.question);
    })
    .map((i) => {
      const root = rootCauseText(i.summary);
      const aboutDay = root.includes(story.date) || i.question.includes(story.date);
      const aboutMetric = metricWords.test(root);
      const aboutDirection = DIRECTION_WORDS[story.direction].test(root);
      if (!aboutDay || !aboutMetric || !aboutDirection) return null;
      const question = i.question;
      const score =
        (metricWords.test(question) ? 4 : 0) +
        (DIRECTION_WORDS[story.direction].test(question) ? 2 : 0) +
        (ASKS_WHY.test(question) ? 1 : 0);
      return { i, score, at: new Date(i.createdAt).getTime() };
    })
    .filter((x): x is { i: T; score: number; at: number } => x !== null)
    .sort((a, b) => b.score - a.score || b.at - a.at);
  return scored[0]?.i ?? null;
}
