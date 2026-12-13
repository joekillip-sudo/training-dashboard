/**
 * Periodisation planner.
 *
 * Works backwards from a target race: race week, a two-week taper (volume cut
 * 25–40 % with intensity held; Bosquet et al. 2007), three peak weeks, up to
 * six build weeks, and base weeks before that. A forward pass then enforces
 * safe progression: no more than +10 % volume a week, and a down week every
 * fourth week while loading. So a short lead time, or an athlete coming back
 * from a break, may not reach the requested peak volume.
 */
import { tissueCapacityKm } from './injury';
import { chronicRunKm, clamp } from './load';
import { maintenanceKm } from './adaptation';
import type { Athlete, EventCode, Phase, WeeklyPlan } from './types';

export const MAX_VOLUME_KM = 250;
export const MAX_QUALITY_SHARE = 0.4;
export const MAX_STRENGTH = 3;
export const MAX_WEEKLY_RAMP = 1.1;
export const DOWN_WEEK_FACTOR = 0.8;
export const MIN_START_KM = 20;

export const PHASE_INFO: Record<Phase, { label: string; description: string }> = {
  base: {
    label: 'Base',
    description: 'Builds aerobic volume and tissue tolerance with mostly easy running.',
  },
  build: {
    label: 'Build',
    description: 'Adds threshold and VO2max work on top of a stable volume.',
  },
  peak: {
    label: 'Peak',
    description: 'Highest race-specific load. Fatigue is high, so form is low.',
  },
  taper: {
    label: 'Taper',
    description: 'Cuts volume 25–40 % while keeping intensity, so fatigue clears faster than fitness.',
  },
  race: { label: 'Race', description: 'Race week: light volume, sharpening only.' },
  recovery: {
    label: 'Recovery',
    description: 'Lets tissue and the immune system recover after a peak or a race.',
  },
};

/** Race-specific quality share during peak and taper. */
export const EVENT_QUALITY_SHARE: Record<EventCode, number> = {
  '1500m': 0.22,
  '5000m': 0.2,
  '10000m': 0.17,
  XC: 0.17,
};

export function sanitizePlan(plan: WeeklyPlan): WeeklyPlan {
  return {
    phase: plan.phase,
    volumeKm: Math.round(clamp(plan.volumeKm, 0, MAX_VOLUME_KM)),
    qualityShare: Math.round(clamp(plan.qualityShare, 0, MAX_QUALITY_SHARE) * 100) / 100,
    strengthSessions: Math.round(clamp(plan.strengthSessions, 0, MAX_STRENGTH)),
  };
}

export function planForWeek(athlete: Pick<Athlete, 'plan'>, absWeek: number): WeeklyPlan {
  return athlete.plan.overrides[absWeek] ?? athlete.plan.standard;
}

/**
 * A sensible peak volume: enough to drive aerobic gains towards the athlete's
 * ceiling (less for 1500 m specialists), never below what they already run,
 * and within 90 % of tissue capacity.
 */
export function suggestedPeakKm(athlete: Pick<Athlete, 'physiology' | 'potential' | 'specialty' | 'history'>): number {
  const capacity = tissueCapacityKm(athlete.physiology.durability) * 0.9;
  const eventFactor = athlete.specialty === '1500m' ? 0.8 : athlete.specialty === '5000m' ? 0.92 : 1;
  const useful = maintenanceKm(athlete.potential.aerobic) * 1.15 * eventFactor;
  const current = chronicRunKm(athlete.history) * 1.1;
  return Math.round(Math.min(capacity, Math.max(useful, current)));
}

export interface MacrocycleInput {
  startAbsWeek: number;
  raceAbsWeek: number;
  event: EventCode;
  /** Running km the athlete has been averaging (chronic), the start of the ramp. */
  currentKm: number;
  peakKm: number;
  strengthSessions: number;
}

export interface PlannedWeek {
  absWeek: number;
  plan: WeeklyPlan;
}

/** Builds week-by-week plans from `startAbsWeek` to one recovery week after the race. */
export function buildMacrocycle(input: MacrocycleInput): PlannedWeek[] {
  const weeksToRace = input.raceAbsWeek - input.startAbsWeek;
  if (weeksToRace < 0) return [];
  const peakKm = clamp(input.peakKm, MIN_START_KM, MAX_VOLUME_KM);
  const eventQ = EVENT_QUALITY_SHARE[input.event];
  const strength = clamp(Math.round(input.strengthSessions), 0, MAX_STRENGTH);

  // Phase of each week before the race, counted backwards from the race.
  const phaseAt = (weeksBefore: number): Phase => {
    if (weeksBefore === 0) return 'race';
    if (weeksBefore <= 2) return 'taper';
    if (weeksBefore <= 5) return 'peak';
    if (weeksBefore <= 11) return 'build';
    return 'base';
  };

  // Forward pass over the loading weeks to enforce safe progression.
  let lastLoaded = Math.max(input.currentKm, MIN_START_KM);
  let maxAchieved = lastLoaded;
  let loadingIndex = 0;
  const weeks: PlannedWeek[] = [];
  for (let w = input.startAbsWeek; w <= input.raceAbsWeek; w++) {
    const before = input.raceAbsWeek - w;
    const phase = phaseAt(before);
    if (phase === 'race' || phase === 'taper') {
      weeks.push({ absWeek: w, plan: { phase, volumeKm: 0, qualityShare: eventQ, strengthSessions: 0 } });
      continue;
    }
    const target =
      phase === 'base' ? peakKm * 0.9 : phase === 'build' ? peakKm * (0.9 + 0.1 * ((11 - before) / 6)) : peakKm;
    const isDownWeek = phase !== 'peak' && loadingIndex % 4 === 3;
    loadingIndex++;
    let volume: number;
    if (isDownWeek) {
      volume = lastLoaded * DOWN_WEEK_FACTOR;
    } else {
      volume = Math.min(target, lastLoaded * MAX_WEEKLY_RAMP);
      lastLoaded = volume;
      maxAchieved = Math.max(maxAchieved, volume);
    }
    const quality =
      phase === 'base' ? 0.08 : phase === 'build' ? 0.12 + (eventQ - 0.12) * ((11 - before) / 6) : eventQ + 0.02;
    const s = phase === 'peak' ? Math.min(strength, 1) : strength;
    weeks.push({ absWeek: w, plan: { phase, volumeKm: volume, qualityShare: quality, strengthSessions: s } });
  }

  // Taper and race week are fractions of the highest volume actually reached.
  const taperFraction = (before: number): number => (before === 2 ? 0.75 : before === 1 ? 0.6 : 0.5);
  for (const week of weeks) {
    if (week.plan.phase === 'taper' || week.plan.phase === 'race') {
      const before = input.raceAbsWeek - week.absWeek;
      week.plan = {
        ...week.plan,
        volumeKm: maxAchieved * taperFraction(before),
        strengthSessions: week.plan.phase === 'race' ? 0 : Math.min(strength, 1),
      };
    }
  }

  weeks.push({
    absWeek: input.raceAbsWeek + 1,
    plan: { phase: 'recovery', volumeKm: maxAchieved * 0.6, qualityShare: 0.05, strengthSessions: Math.min(strength, 1) },
  });

  return weeks.map((w) => ({ absWeek: w.absWeek, plan: sanitizePlan(w.plan) }));
}
