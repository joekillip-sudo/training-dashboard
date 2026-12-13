/**
 * Training load model.
 *
 * Load units (LU) are distance weighted by intensity, in the same spirit as
 * session-RPE or TRIMP: an easy kilometre is 1 LU, a kilometre at threshold
 * pace or faster is 2.2 LU (roughly the ratio of session-RPE for quality work
 * to easy running), and each strength session adds a fixed 12 LU.
 *
 * Two views of load sit on top of that:
 *  - Banister impulse–response: fitness and fatigue are exponentially weighted
 *    averages of load with time constants of 42 and 7 days. Form = fitness − fatigue.
 *  - Acute:chronic workload ratio (ACWR, Gabbett 2016): this week's load over the
 *    mean of the previous four weeks (the "uncoupled" form).
 */
import type { WeekLoadRecord } from './types';

export const EASY_LU_PER_KM = 1.0;
export const QUALITY_LU_PER_KM = 2.2;
export const STRENGTH_LU_PER_SESSION = 12;

/** Fitness time constant in weeks (42 days). */
export const FITNESS_TAU_WEEKS = 6;
/** Fatigue time constant in weeks (7 days). */
export const FATIGUE_TAU_WEEKS = 1;

export const CHRONIC_WINDOW_WEEKS = 4;
export const ACWR_CAP = 3;
/** Below this chronic load (LU) the ratio is meaningless, so a floor is used instead. */
export const MIN_CHRONIC_LU = 15;

const FITNESS_ALPHA = 1 - Math.exp(-1 / FITNESS_TAU_WEEKS);
const FATIGUE_ALPHA = 1 - Math.exp(-1 / FATIGUE_TAU_WEEKS);

export function clamp(x: number, lo: number, hi: number): number {
  if (Number.isNaN(x)) return lo;
  return Math.min(hi, Math.max(lo, x));
}

export function weekLoad(runKm: number, qualityKm: number, crossLoad: number, strengthSessions: number): number {
  const run = Math.max(0, runKm);
  const quality = clamp(qualityKm, 0, run);
  const easy = run - quality;
  return (
    easy * EASY_LU_PER_KM +
    quality * QUALITY_LU_PER_KM +
    Math.max(0, crossLoad) +
    Math.max(0, strengthSessions) * STRENGTH_LU_PER_SESSION
  );
}

export interface BanisterState {
  fitness: number;
  fatigue: number;
}

export function updateBanister(prev: BanisterState, load: number): BanisterState {
  return {
    fitness: prev.fitness + (load - prev.fitness) * FITNESS_ALPHA,
    fatigue: prev.fatigue + (load - prev.fatigue) * FATIGUE_ALPHA,
  };
}

/**
 * Form relative to fitness, so a small and a large squad member are on the same
 * scale. Negative means carrying fatigue; around +0.2 to +0.45 is race-ready.
 */
export function formRatio(fitness: number, fatigue: number): number {
  return (fitness - fatigue) / Math.max(fitness, 20);
}

/** Mean load of the last `CHRONIC_WINDOW_WEEKS` completed weeks. */
export function chronicLoad(history: readonly WeekLoadRecord[]): number {
  const recent = history.slice(-CHRONIC_WINDOW_WEEKS);
  if (recent.length === 0) return 0;
  return recent.reduce((s, r) => s + r.load, 0) / recent.length;
}

/** Mean running km over the last `CHRONIC_WINDOW_WEEKS` completed weeks. */
export function chronicRunKm(history: readonly WeekLoadRecord[]): number {
  const recent = history.slice(-CHRONIC_WINDOW_WEEKS);
  if (recent.length === 0) return 0;
  return recent.reduce((s, r) => s + r.runKm, 0) / recent.length;
}

/**
 * Acute:chronic ratio for a week with load `acute`, given the completed weeks
 * before it. Guards against a near-zero chronic load (new or long-injured
 * athletes) by flooring the denominator, and caps the result.
 */
export function acwr(acute: number, history: readonly WeekLoadRecord[]): number {
  const chronic = chronicLoad(history);
  const denom = Math.max(chronic, MIN_CHRONIC_LU);
  if (acute <= 0) return 0;
  return clamp(acute / denom, 0, ACWR_CAP);
}

export type AcwrZone = 'low' | 'optimal' | 'caution' | 'danger';

export function acwrZone(ratio: number): AcwrZone {
  if (ratio < 0.8) return 'low';
  if (ratio <= 1.3) return 'optimal';
  if (ratio <= 1.5) return 'caution';
  return 'danger';
}

export type FormZone = 'overreached' | 'fatigued' | 'neutral' | 'fresh' | 'detraining';

export function formZone(ratio: number): FormZone {
  if (ratio < -0.3) return 'overreached';
  if (ratio < -0.12) return 'fatigued';
  if (ratio < 0.05) return 'neutral';
  if (ratio <= 0.45) return 'fresh';
  return 'detraining';
}

export const FORM_ZONE_LABEL: Record<FormZone, string> = {
  overreached: 'Overreached',
  fatigued: 'Fatigued',
  neutral: 'Training',
  fresh: 'Fresh',
  detraining: 'Losing fitness',
};

export const ACWR_ZONE_LABEL: Record<AcwrZone, string> = {
  low: 'Underloaded',
  optimal: 'Sweet spot',
  caution: 'Spike',
  danger: 'Danger',
};
