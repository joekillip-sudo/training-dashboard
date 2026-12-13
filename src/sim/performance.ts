/**
 * Race performance model.
 *
 * Aerobic capacity maps to a VDOT (Daniels & Gilbert), and race times come from
 * Daniels' oxygen-cost and time-to-exhaustion equations:
 *
 *   VO2(v)  = −4.60 + 0.182258·v + 0.000104·v²            (v in m/min)
 *   %max(t) = 0.8 + 0.1894393·e^(−0.012778·t) + 0.2989558·e^(−0.1932605·t)   (t in min)
 *   VDOT    = VO2(d/t) / %max(t)
 *
 * The time for a distance is the t that solves that equation. Event-specific
 * qualities (speed for 1500 m, threshold for 10 km) and the athlete's form
 * shift the effective VDOT by a few percent. That is the size of a good taper
 * (Mujika & Padilla: 2–3 %).
 */
import { clamp, formRatio } from './load';
import type { Rng } from './rng';
import type { Athlete, EventCode, RaceTier, Sex } from './types';

export const EVENT_DISTANCE_M: Record<EventCode, number> = {
  '1500m': 1500,
  '5000m': 5000,
  '10000m': 10000,
  XC: 10000,
};

export const EVENT_LABEL: Record<EventCode, string> = {
  '1500m': '1500 m',
  '5000m': '5000 m',
  '10000m': '10,000 m',
  XC: 'Cross country (10 km)',
};

/** Female VDOTs sit about 10 % below male VDOTs for the same relative ability. */
const SEX_FACTOR: Record<Sex, number> = { M: 1, F: 0.9 };

export function baseVdot(aerobic: number, sex: Sex): number {
  return (35 + 0.5 * clamp(aerobic, 0, 100)) * SEX_FACTOR[sex];
}

export function vo2Cost(velocityMPerMin: number): number {
  return -4.6 + 0.182258 * velocityMPerMin + 0.000104 * velocityMPerMin * velocityMPerMin;
}

export function fractionSustainable(minutes: number): number {
  return 0.8 + 0.1894393 * Math.exp(-0.012778 * minutes) + 0.2989558 * Math.exp(-0.1932605 * minutes);
}

export function vdotForPerformance(distanceM: number, seconds: number): number {
  const minutes = seconds / 60;
  return vo2Cost(distanceM / minutes) / fractionSustainable(minutes);
}

/** Solves Daniels' equation for race time in seconds. Valid for VDOT 20–95. */
export function timeForVdot(vdot: number, distanceM: number): number {
  const target = clamp(vdot, 20, 95);
  let lo = 1; // minutes
  let hi = 600;
  // VDOT implied by a time falls as the time gets longer, so bisect.
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (vdotForPerformance(distanceM, mid * 60) > target) lo = mid;
    else hi = mid;
  }
  return ((lo + hi) / 2) * 60;
}

/** Percentage change to VDOT from event-specific qualities. */
export function eventModifier(athlete: Pick<Athlete, 'physiology'>, event: EventCode): number {
  const { speed, threshold, durability } = athlete.physiology;
  const s = speed - 60;
  const t = threshold - 60;
  switch (event) {
    case '1500m':
      return s * 0.0015 + t * 0.0003;
    case '5000m':
      return s * 0.0006 + t * 0.0008;
    case '10000m':
      return s * 0.0002 + t * 0.0012;
    case 'XC':
      return s * 0.0002 + t * 0.0012 + (durability - 60) * 0.0003;
  }
}

/**
 * Percentage change to VDOT from form. Rises to +3 % when fresh (form +30 % to
 * +45 %, what a two-week taper produces), drops when fatigued, and tails off
 * when so rested that fitness is fading.
 */
export function formModifier(ratio: number): number {
  let m: number;
  if (ratio > 0.45) m = 0.03 - 0.04 * (ratio - 0.45);
  else if (ratio >= 0.3) m = 0.03;
  else if (ratio >= 0) m = (0.03 * ratio) / 0.3;
  else m = 0.06 * ratio;
  return clamp(m, -0.05, 0.03);
}

export interface PerformanceBreakdown {
  baseVdot: number;
  eventPct: number;
  formPct: number;
  conditionPct: number;
  effectiveVdot: number;
  timeSec: number;
}

/** Predicted race time with every adjustment broken out. `ratio` defaults to the athlete's current form. */
export function predictPerformance(
  athlete: Athlete,
  event: EventCode,
  courseFactor = 1,
  ratio = formRatio(athlete.fitness, athlete.fatigue),
): PerformanceBreakdown {
  const base = baseVdot(athlete.physiology.aerobic, athlete.sex);
  const eventPct = eventModifier(athlete, event);
  const formPct = formModifier(ratio);
  let conditionPct = 0;
  if (athlete.overreachWeeks >= 3) conditionPct -= 0.02;
  if (athlete.health.kind === 'returning') conditionPct -= 0.015;
  const effectiveVdot = base * (1 + eventPct + formPct + conditionPct);
  const timeSec = timeForVdot(effectiveVdot, EVENT_DISTANCE_M[event]) * courseFactor;
  return { baseVdot: base, eventPct, formPct, conditionPct, effectiveVdot, timeSec };
}

/** Day-to-day variation for trained runners is about 1 % of race time (Hopkins & Hewson 2001). */
export const RACE_DAY_CV = 0.01;

export function raceDayTime(rng: Rng, predictedSec: number): number {
  return predictedSec * Math.exp(rng.normal(0, RACE_DAY_CV));
}

const FIELD: Record<RaceTier, { vdot: number; sd: number; size: number }> = {
  club: { vdot: 56, sd: 6, size: 40 },
  regional: { vdot: 61, sd: 5, size: 80 },
  national: { vdot: 69, sd: 4, size: 120 },
  international: { vdot: 77, sd: 3, size: 30 },
};

/** Generates rival finishing times (seconds), sorted fastest first. */
export function simulateField(
  rng: Rng,
  tier: RaceTier,
  sex: Sex,
  event: EventCode,
  courseFactor: number,
): number[] {
  const spec = FIELD[tier];
  const times: number[] = [];
  for (let i = 0; i < spec.size; i++) {
    const vdot = clamp(rng.normal(spec.vdot, spec.sd), 35, 88) * SEX_FACTOR[sex];
    times.push(raceDayTime(rng, timeForVdot(vdot, EVENT_DISTANCE_M[event]) * courseFactor));
  }
  return times.sort((a, b) => a - b);
}

/** 1-based place of `time` among rival times (rivals with an equal time finish ahead). */
export function placeInField(time: number, field: readonly number[]): number {
  let ahead = 0;
  for (const t of field) {
    if (t <= time) ahead++;
    else break;
  }
  return ahead + 1;
}

export function formatTime(seconds: number, event?: EventCode): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '–';
  const tenths = event === '1500m';
  const total = tenths ? Math.round(seconds * 10) / 10 : Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = tenths ? s.toFixed(1).padStart(4, '0') : String(Math.floor(s)).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
