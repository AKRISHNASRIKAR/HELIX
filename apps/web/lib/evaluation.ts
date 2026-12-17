/** Typed view of lib/benchmark-results.json, written by tests/benchmarks/report.py. */
import raw from './benchmark-results.json';

export interface Dataset {
  name: string;
  kind: string;
  size: string;
  source: string;
  url: string | null;
  licence: string;
  usedFor: string;
}

export interface DetectionRow {
  method: string;
  helix: boolean;
  f1: number;
  precision: number;
  recall: number;
  bestF1: number;
  bestThreshold: string;
}

export interface DetectionBlock {
  title: string;
  note: string;
  rows: DetectionRow[];
}

export interface ForecastRow {
  series: string;
  real: boolean;
  days: number;
  helix: number;
  seasonalNaive: number;
  seasonalMean: number;
  naive: number;
  coverage: number;
}

export interface Measure {
  label: string;
  k: number;
  n: number;
  ci: string;
}

export interface QuestionMode extends Measure {
  controlsQuiet: number;
  controls: number;
}

export interface RootCause {
  set: string;
  scenarios: number;
  questionModes: QuestionMode[];
  measures: Measure[];
  untraced: number;
  numbersChecked: number;
  byType: { type: string; k: number; n: number }[];
  patterns: { label: string; count: number; of: number; example: string | null }[];
  beforeAfter: { set: string; before: [number, number]; after: [number, number] }[];
}

export interface MetricCard {
  title: string;
  cases: string;
  matrix?: { tp: number; fp: number; fn: number; tn: number };
  labels?: { tp: string; fp: string; fn: string; tn: string };
  scores?: { precision: number; recall: number; f1: number; accuracy?: number; specificity?: number };
  note?: string;
  bySize?: Record<string, number>;
  forecast?: { series: string; helix: number; baseline: number; coverage: number }[];
}

export interface BenchmarkResults {
  generatedAt: string;
  standard?: MetricCard[];
  datasets: Dataset[];
  limits: string[];
  detection?: DetectionBlock[];
  forecasting?: ForecastRow[];
  rootCause?: RootCause;
}

export const RESULTS = raw as unknown as BenchmarkResults;

/** HELIX's row and the best baseline row (by F1 at the monitor threshold) of one block. */
export function detectionVerdict(block: DetectionBlock) {
  const helix = block.rows.find((r) => r.helix);
  const baselines = block.rows.filter((r) => !r.helix);
  const best = baselines.reduce<DetectionRow | null>((b, r) => (b === null || r.f1 > b.f1 ? r : b), null);
  return { helix, best, better: !!helix && !!best && helix.f1 > best.f1 };
}

/** Lowest-MASE baseline of a forecasting row. */
export function bestForecastBaseline(row: ForecastRow) {
  const options = [
    { name: 'Seasonal naive', mase: row.seasonalNaive },
    { name: 'Seasonal mean', mase: row.seasonalMean },
    { name: 'Naive', mase: row.naive },
  ];
  return options.reduce((b, o) => (o.mase < b.mase ? o : b));
}

export function pct(k: number, n: number): string {
  return n ? `${Math.round((k / n) * 100)}%` : 'n/a';
}
