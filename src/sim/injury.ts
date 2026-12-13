/**
 * Injury and illness model.
 *
 * Each week an athlete has a hazard of a new time-loss injury:
 *
 *   p = 1 − exp(−BASE_HAZARD × Π multipliers)
 *
 * BASE_HAZARD (1.1 % a week) gives a well-managed athlete about a 40–45 %
 * chance of at least one time-loss injury a season, in line with annual
 * prevalence in competitive distance runners. The multipliers are the
 * established risk factors:
 *
 *  - ACWR spikes (Gabbett 2016): flat in 0.8–1.3, rising steeply above 1.5.
 *  - Volume beyond the athlete's tissue capacity, which scales with durability.
 *  - A high share of quality running (soft-tissue strain).
 *  - Accumulated fatigue (negative form).
 *  - Injury in the past year, the strongest single predictor.
 *  - Age above 30.
 *  - Strength training lowers risk (Lauersen et al. 2014: around a third fewer injuries).
 *  - Being in a return-to-run protocol.
 *
 * Which injury occurs is weighted by what drove the risk: volume tends to cause
 * bone stress injuries, intensity causes muscle and tendon injuries, and general
 * overload causes the classic overuse syndromes.
 */
import { clamp } from './load';
import type { Rng } from './rng';
import type { AilmentDef, AilmentDriver, Athlete, InjuryRecord } from './types';

export const BASE_HAZARD = 0.011;
export const BASE_ILLNESS_HAZARD = 0.008;
export const MAX_WEEKLY_PROBABILITY = 0.6;
export const RETURN_QUALITY_CAP = 0.08;

export const AILMENTS: readonly AilmentDef[] = [
  {
    id: 'mtss',
    name: 'Medial tibial stress syndrome',
    category: 'bone',
    driver: 'volume',
    minWeeks: 2,
    maxWeeks: 5,
    crossTrainingAllowed: true,
    baseWeight: 1.0,
    description: 'Shin splints: bone stress reaction along the inner tibia from repetitive loading.',
  },
  {
    id: 'tibial_sf',
    name: 'Tibial stress fracture',
    category: 'bone',
    driver: 'volume',
    minWeeks: 6,
    maxWeeks: 12,
    crossTrainingAllowed: true,
    baseWeight: 0.35,
    description: 'Bone failing under repetitive load faster than it can remodel. Pool running only.',
  },
  {
    id: 'metatarsal_sf',
    name: 'Metatarsal stress fracture',
    category: 'bone',
    driver: 'volume',
    minWeeks: 6,
    maxWeeks: 10,
    crossTrainingAllowed: true,
    baseWeight: 0.3,
    description: 'Stress fracture in the forefoot, usually the second or third metatarsal.',
  },
  {
    id: 'achilles',
    name: 'Achilles tendinopathy',
    category: 'tendon',
    driver: 'intensity',
    minWeeks: 3,
    maxWeeks: 10,
    crossTrainingAllowed: true,
    baseWeight: 0.9,
    description: 'Overloaded Achilles tendon, typically after more fast running or spikes.',
  },
  {
    id: 'hamstring',
    name: 'Hamstring strain',
    category: 'muscle',
    driver: 'intensity',
    minWeeks: 2,
    maxWeeks: 6,
    crossTrainingAllowed: true,
    baseWeight: 0.8,
    description: 'Muscle strain, usually during fast running or sprint finishes.',
  },
  {
    id: 'calf',
    name: 'Calf strain',
    category: 'muscle',
    driver: 'intensity',
    minWeeks: 1,
    maxWeeks: 4,
    crossTrainingAllowed: true,
    baseWeight: 1.0,
    description: 'Gastrocnemius or soleus strain, common after a jump in intensity.',
  },
  {
    id: 'plantar',
    name: 'Plantar fasciitis',
    category: 'tendon',
    driver: 'overload',
    minWeeks: 3,
    maxWeeks: 8,
    crossTrainingAllowed: true,
    baseWeight: 0.8,
    description: 'Irritated plantar fascia under the heel, worst first thing in the morning.',
  },
  {
    id: 'itbs',
    name: 'Iliotibial band syndrome',
    category: 'joint',
    driver: 'overload',
    minWeeks: 2,
    maxWeeks: 6,
    crossTrainingAllowed: true,
    baseWeight: 0.9,
    description: 'Lateral knee pain from a sudden increase in mileage.',
  },
  {
    id: 'pfps',
    name: 'Patellofemoral pain',
    category: 'joint',
    driver: 'overload',
    minWeeks: 2,
    maxWeeks: 5,
    crossTrainingAllowed: true,
    baseWeight: 0.8,
    description: "Runner's knee: pain around the kneecap under load.",
  },
  {
    id: 'urti',
    name: 'Upper respiratory infection',
    category: 'illness',
    driver: 'fatigue',
    minWeeks: 1,
    maxWeeks: 2,
    crossTrainingAllowed: false,
    baseWeight: 1.0,
    description: 'A cold or chest infection. Heavy training suppresses immune function.',
  },
  {
    id: 'post_viral',
    name: 'Post-viral fatigue',
    category: 'illness',
    driver: 'fatigue',
    minWeeks: 3,
    maxWeeks: 6,
    crossTrainingAllowed: false,
    baseWeight: 0.12,
    description: 'Lingering fatigue after a virus, more likely when already overreached.',
  },
];

const AILMENT_BY_ID = new Map(AILMENTS.map((a) => [a.id, a]));

export function getAilment(id: string): AilmentDef {
  const a = AILMENT_BY_ID.get(id);
  if (!a) throw new Error(`Unknown ailment "${id}"`);
  return a;
}

export interface RiskFactor {
  key: 'acwr' | 'volume' | 'intensity' | 'fatigue' | 'history' | 'age' | 'strength' | 'return';
  label: string;
  multiplier: number;
  detail: string;
}

export interface RiskInput {
  athlete: Pick<Athlete, 'age' | 'physiology' | 'injuries'>;
  runKm: number;
  qualityKm: number;
  strengthSessions: number;
  acwr: number;
  formRatio: number;
  inReturnProtocol: boolean;
  absWeek: number;
}

export interface RiskAssessment {
  /** Probability of a new injury this week, 0–MAX_WEEKLY_PROBABILITY. */
  probability: number;
  factors: RiskFactor[];
  /** How strongly each driver contributes; used to choose the injury. */
  drivers: Record<Exclude<AilmentDriver, 'fatigue'>, number>;
}

/** Weekly running km the athlete's bones and tendons tolerate, from durability. */
export function tissueCapacityKm(durability: number): number {
  return 40 + 1.2 * clamp(durability, 0, 100);
}

export function acwrMultiplier(ratio: number): number {
  if (ratio <= 0) return 1;
  if (ratio < 0.8) return 1 + (0.8 - ratio) * 0.5;
  if (ratio <= 1.3) return 1;
  if (ratio <= 1.5) return 1 + (ratio - 1.3) * 3;
  return 1.6 + (ratio - 1.5) * 4;
}

export function volumeMultiplier(runKm: number, durability: number): number {
  const ratio = runKm / tissueCapacityKm(durability);
  return ratio <= 0.85 ? 1 : 1 + 2.5 * (ratio - 0.85);
}

export function intensityMultiplier(qualityShare: number): number {
  return qualityShare <= 0.2 ? 1 : 1 + 4 * (qualityShare - 0.2);
}

export function fatigueMultiplier(formRatio: number): number {
  return formRatio >= -0.15 ? 1 : 1 + 1.5 * (-0.15 - formRatio);
}

export function recentInjuries(injuries: readonly InjuryRecord[], absWeek: number): number {
  return injuries.filter((i) => absWeek - i.startAbsWeek < 52).length;
}

export function assessInjuryRisk(input: RiskInput): RiskAssessment {
  const { athlete, runKm, qualityKm, strengthSessions, acwr, formRatio, inReturnProtocol, absWeek } = input;
  const durability = athlete.physiology.durability;
  const qualityShare = runKm > 0 ? clamp(qualityKm / runKm, 0, 1) : 0;
  const capacity = tissueCapacityKm(durability);
  const recent = recentInjuries(athlete.injuries, absWeek);
  const strength = clamp(Math.round(strengthSessions), 0, 3);

  const factors: RiskFactor[] = [
    {
      key: 'acwr',
      label: 'Load spike (ACWR)',
      multiplier: acwrMultiplier(acwr),
      detail: `Acute:chronic ratio ${acwr.toFixed(2)}. Risk is flat between 0.8 and 1.3 and climbs steeply above 1.5.`,
    },
    {
      key: 'volume',
      label: 'Volume vs tissue capacity',
      multiplier: volumeMultiplier(runKm, durability),
      detail: `${Math.round(runKm)} km against an estimated ${Math.round(capacity)} km capacity (durability ${Math.round(durability)}). Risk rises above 85 % of capacity.`,
    },
    {
      key: 'intensity',
      label: 'Intensity share',
      multiplier: intensityMultiplier(qualityShare),
      detail: `${Math.round(qualityShare * 100)} % of running at threshold or faster. Above 20 % loads muscles and tendons hard.`,
    },
    {
      key: 'fatigue',
      label: 'Accumulated fatigue',
      multiplier: fatigueMultiplier(formRatio),
      detail: `Form ${(formRatio * 100).toFixed(0)} %. Tired tissue absorbs load less well below −15 %.`,
    },
    {
      key: 'history',
      label: 'Injury in past year',
      multiplier: 1 + 0.4 * Math.min(recent, 3),
      detail: `${recent} injur${recent === 1 ? 'y' : 'ies'} in the last 52 weeks. Previous injury is the strongest predictor of the next one.`,
    },
    {
      key: 'age',
      label: 'Age',
      multiplier: athlete.age > 30 ? 1 + 0.03 * (athlete.age - 30) : 1,
      detail: `Age ${athlete.age}. Tissue recovery slows from the early 30s.`,
    },
    {
      key: 'strength',
      label: 'Strength & conditioning',
      multiplier: 1 - 0.1 * strength,
      detail: `${strength} session${strength === 1 ? '' : 's'} a week. Strength training cuts overuse injuries by around a third.`,
    },
    {
      key: 'return',
      label: 'Return-to-run protocol',
      multiplier: inReturnProtocol ? 1.35 : 1,
      detail: inReturnProtocol
        ? 'Recently injured tissue is still remodelling.'
        : 'Not in a return-to-run protocol.',
    },
  ];

  const total = factors.reduce((p, f) => p * f.multiplier, 1);
  const probability = clamp(1 - Math.exp(-BASE_HAZARD * total), 0, MAX_WEEKLY_PROBABILITY);

  const byKey = (k: RiskFactor['key']): number => factors.find((f) => f.key === k)?.multiplier ?? 1;
  const drivers = {
    volume: byKey('volume') + (1 - durability / 100) * 0.5,
    intensity: byKey('intensity') * (1 + Math.max(0, acwr - 1.3)),
    overload: byKey('acwr') * byKey('fatigue'),
  };

  return { probability, factors, drivers };
}

/** Weekly probability of illness. Rises with deep fatigue and prolonged overreaching. */
export function illnessProbability(formRatio: number, overreachWeeks: number): number {
  const fatigue = formRatio < -0.2 ? 1 + 4 * (-0.2 - formRatio) : 1;
  const overreach = overreachWeeks >= 3 ? 2 : 1;
  return clamp(BASE_ILLNESS_HAZARD * fatigue * overreach, 0, MAX_WEEKLY_PROBABILITY);
}

/** Chooses which injury occurs, weighted by risk drivers and the athlete's history. */
export function chooseInjury(rng: Rng, risk: RiskAssessment, history: readonly InjuryRecord[]): AilmentDef {
  const pool = AILMENTS.filter((a) => a.category !== 'illness');
  return rng.weighted(pool, (a) => {
    const driver = a.driver === 'fatigue' ? 1 : risk.drivers[a.driver];
    const recurrence = history.some((h) => h.ailmentId === a.id) ? 2 : 1;
    return a.baseWeight * driver * recurrence;
  });
}

export function chooseIllness(rng: Rng, overreachWeeks: number): AilmentDef {
  const pool = AILMENTS.filter((a) => a.category === 'illness');
  return rng.weighted(pool, (a) => a.baseWeight * (a.id === 'post_viral' && overreachWeeks >= 3 ? 3 : 1));
}

/** Time out for a new injury. Low durability pushes bone injuries towards the long end. */
export function rollSeverity(rng: Rng, ailment: AilmentDef, durability: number): number {
  const span = ailment.maxWeeks - ailment.minWeeks;
  const skew = ailment.category === 'bone' ? clamp((60 - durability) / 100, 0, 0.4) : 0;
  const u = clamp(rng.next() + skew, 0, 0.9999);
  return ailment.minWeeks + Math.floor(u * (span + 1));
}

/** Number of return-to-run stages for a given time out. */
export function returnStages(weeksOut: number): number {
  return clamp(Math.ceil(weeksOut / 2), 1, 5);
}

/** Fraction of pre-injury volume allowed at a stage of the return-to-run protocol. */
export function returnVolumeFraction(stage: number, totalStages: number): number {
  return 0.4 + (0.5 * stage) / totalStages;
}
