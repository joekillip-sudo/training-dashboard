/**
 * Physiological adaptation and ageing.
 *
 * Each week of training supports a level of each quality: more running supports
 * a higher aerobic level, more quality km a higher threshold. The quality moves a
 * small step towards that level each week (first-order adaptation), capped at the
 * genetic ceiling. A fitter athlete needs more running just to stay where they are.
 * Gains also need recovery: prolonged overreaching blunts them (non-functional
 * overreaching), and older athletes adapt more slowly.
 */
import { clamp } from './load';
import type { Physiology, Potential } from './types';

/** Cross-training counts at 60 % of running for aerobic stimulus (pool running, cycling). */
export const CROSS_TRAINING_AEROBIC_TRANSFER = 0.6;

export function trainability(age: number): number {
  if (age < 20) return 1.4;
  if (age < 23) return 1.25;
  if (age < 28) return 1.0;
  if (age < 32) return 0.85;
  if (age < 36) return 0.7;
  return 0.55;
}

/** Weekly km (running plus discounted cross-training) needed to hold a given aerobic level. */
export function maintenanceKm(aerobic: number): number {
  return 25 + 0.9 * aerobic;
}

/** The aerobic level a week of training supports: the inverse of `maintenanceKm`. */
export function aerobicTarget(effectiveKm: number): number {
  return (effectiveKm - 25) / 0.9;
}

/** The threshold level supported by a week's quality km. */
export function thresholdTarget(qualityKm: number): number {
  return 25 + 4.5 * qualityKm;
}

/** The speed level supported by a week's share of fast running and strength work. */
export function speedTarget(qualityShare: number, strengthSessions: number): number {
  return 35 + 120 * qualityShare + 4 * clamp(strengthSessions, 0, 3);
}

export interface AdaptationInput {
  runKm: number;
  qualityKm: number;
  crossLoad: number;
  strengthSessions: number;
  age: number;
  acwr: number;
  formRatio: number;
  overreachWeeks: number;
  injured: boolean;
}

/**
 * Weekly rates at which a quality moves towards the level the training supports.
 * A gain rate of 0.035 gives a time constant of about 29 weeks: most of a change
 * in training shows up over a season. Detraining is slower per week here than
 * gains, but the gap is usually far larger (a week off targets near zero), so
 * four weeks of complete rest costs around 5 % of VDOT.
 */
export const RATES = {
  aerobic: { gain: 0.035, loss: 0.025 },
  threshold: { gain: 0.04, loss: 0.03 },
  speed: { gain: 0.02, loss: 0.015 },
} as const;

export function recoveryMultiplier(formRatio: number, overreachWeeks: number): number {
  if (overreachWeeks >= 3) return 0.4;
  if (formRatio < -0.3) return 0.7;
  return 1;
}

function approach(current: number, target: number, ceiling: number, rates: { gain: number; loss: number }, gainMultiplier: number): number {
  const t = clamp(target, 1, ceiling);
  const delta = t >= current ? rates.gain * gainMultiplier * (t - current) : rates.loss * (t - current);
  return clamp(current + delta, 1, ceiling);
}

export function adaptWeek(phys: Physiology, potential: Potential, input: AdaptationInput): Physiology {
  const gainMult = trainability(input.age) * recoveryMultiplier(input.formRatio, input.overreachWeeks);
  const run = Math.max(0, input.runKm);
  const quality = clamp(input.qualityKm, 0, run);
  const effectiveKm = run + Math.max(0, input.crossLoad) * CROSS_TRAINING_AEROBIC_TRANSFER;

  let durabilityDelta: number;
  if (input.injured || run === 0) {
    durabilityDelta = -0.15;
  } else {
    // Bone and tendon adapt to consistent loading, slowly, with less room near the top.
    const room = (100 - phys.durability) / 50;
    durabilityDelta = 0.06 * clamp(input.strengthSessions, 0, 3) * room;
    if (input.acwr >= 0.8 && input.acwr <= 1.3) durabilityDelta += 0.1 * trainability(input.age) * room;
    else if (input.acwr > 1.5) durabilityDelta -= 0.1;
  }

  return {
    aerobic: approach(phys.aerobic, aerobicTarget(effectiveKm), potential.aerobic, RATES.aerobic, gainMult),
    threshold: approach(phys.threshold, thresholdTarget(quality), potential.threshold, RATES.threshold, gainMult),
    speed: approach(
      phys.speed,
      speedTarget(run > 0 ? quality / run : 0, input.strengthSessions),
      potential.speed,
      RATES.speed,
      gainMult,
    ),
    durability: clamp(phys.durability + durabilityDelta, 1, 100),
  };
}

/**
 * Applied once a season when the athlete turns a year older. Aerobic capacity
 * declines from the early 30s (about 0.5–1 % of VDOT a year at first, then
 * faster), and speed goes earlier and faster. The ceilings drop too.
 */
export function ageOneYear(phys: Physiology, potential: Potential, newAge: number): { phys: Physiology; potential: Potential } {
  if (newAge < 31) return { phys, potential };
  const years = newAge - 31;
  const aerobicLoss = 0.6 + 0.15 * years;
  const thresholdLoss = 0.4 + 0.1 * years;
  const speedLoss = 0.8 + 0.2 * years;
  const durabilityLoss = 0.5 + 0.2 * years;
  const nextPotential: Potential = {
    aerobic: clamp(potential.aerobic - aerobicLoss, 1, 100),
    threshold: clamp(potential.threshold - thresholdLoss, 1, 100),
    speed: clamp(potential.speed - speedLoss, 1, 100),
  };
  return {
    potential: nextPotential,
    phys: {
      aerobic: clamp(phys.aerobic - aerobicLoss, 1, nextPotential.aerobic),
      threshold: clamp(phys.threshold - thresholdLoss, 1, nextPotential.threshold),
      speed: clamp(phys.speed - speedLoss, 1, nextPotential.speed),
      durability: clamp(phys.durability - durabilityLoss, 1, 100),
    },
  };
}
