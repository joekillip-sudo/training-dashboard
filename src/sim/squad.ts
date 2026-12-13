/** Squad generation for a new game. */
import { maintenanceKm } from './adaptation';
import { generateCalendar, toAbsWeek } from './calendar';
import { tissueCapacityKm } from './injury';
import { clamp, weekLoad } from './load';
import { predictPerformance } from './performance';
import { Rng } from './rng';
import { SCHEMA_VERSION } from './schema';
import type { Athlete, EventCode, GameState, Sex, WeekLoadRecord } from './types';
import { EVENT_CODES } from './types';

const FIRST_NAMES: Record<Sex, readonly string[]> = {
  M: ['Tom', 'Callum', 'Rhys', 'Ollie', 'Kofi', 'Mateo', 'Euan', 'Sami', 'Jonah', 'Arun', 'Declan', 'Femi'],
  F: ['Isla', 'Niamh', 'Priya', 'Hannah', 'Freya', 'Amara', 'Lucia', 'Erin', 'Maddie', 'Zara', 'Ciara', 'Tess'],
};
const SURNAMES = [
  'Hartley', 'Okafor', 'Brennan', 'Lindqvist', 'Moreau', 'Achterberg', 'Kaur', 'Doyle', 'Whitfield',
  'Mensah', 'Carvell', 'Rourke', 'Ashdown', 'Tranter', 'Nakamura', 'Pryce', 'Faulkner', 'Ibsen',
];

/** Weeks of synthetic history so ACWR and Banister start in a steady state. */
export const SEED_HISTORY_WEEKS = 6;
export const HISTORY_WEEKS = 104;
export const DEFAULT_SQUAD_SIZE = 8;

export interface NewGameOptions {
  seed: number;
  squadName: string;
  squadSize?: number;
}

export function generateAthlete(rng: Rng, index: number, sex: Sex, specialty: EventCode, startAbsWeek: number): Athlete {
  const age = rng.int(18, 34);
  const potAerobic = clamp(rng.normal(76, 7), 58, 94);
  // Younger athletes are further from their ceiling.
  const gap = age < 23 ? rng.range(10, 22) : age < 28 ? rng.range(4, 12) : rng.range(1, 6);
  const aerobic = clamp(potAerobic - gap, 35, potAerobic);
  const speedBias = specialty === '1500m' ? 12 : specialty === '5000m' ? 4 : -4;
  const thresholdBias = specialty === '10000m' || specialty === 'XC' ? 8 : 0;
  const potential = {
    aerobic: potAerobic,
    threshold: clamp(rng.normal(72 + thresholdBias, 7), 45, 95),
    speed: clamp(rng.normal(66 + speedBias, 8), 35, 95),
  };
  const physiology = {
    aerobic,
    threshold: clamp(potential.threshold - gap * rng.range(0.6, 1.1), 30, potential.threshold),
    speed: clamp(potential.speed - gap * rng.range(0.4, 0.9), 25, potential.speed),
    durability: clamp(rng.normal(62, 11), 30, 88),
  };

  // Habitual volume sits near maintenance and within tissue capacity.
  const habitualKm = Math.round(
    Math.min(maintenanceKm(aerobic) * rng.range(0.95, 1.1), tissueCapacityKm(physiology.durability) * 0.85),
  );
  // Quality share that holds the current threshold level (inverse of thresholdTarget).
  const qualityShare = Math.round(clamp((physiology.threshold - 25) / 4.5 / habitualKm, 0.08, 0.2) * 100) / 100;
  const strength = rng.int(0, 2);
  const load = weekLoad(habitualKm, habitualKm * qualityShare, 0, strength);
  const history: WeekLoadRecord[] = [];
  for (let i = SEED_HISTORY_WEEKS; i >= 1; i--) {
    history.push({
      absWeek: startAbsWeek - i,
      runKm: habitualKm,
      qualityKm: habitualKm * qualityShare,
      crossLoad: 0,
      load,
      acwr: 1,
      fitness: load,
      fatigue: load,
      form: 0,
      injuryRisk: 0,
      status: 'fit',
    });
  }

  const first = rng.pick(FIRST_NAMES[sex]);
  const last = rng.pick(SURNAMES);
  const athlete: Athlete = {
    id: `a${index}`,
    name: `${first} ${last}`,
    sex,
    age,
    specialty,
    physiology,
    potential,
    fitness: load,
    fatigue: load,
    history,
    health: { kind: 'fit' },
    injuries: [],
    overreachWeeks: 0,
    plan: {
      standard: { phase: 'base', volumeKm: habitualKm, qualityShare, strengthSessions: strength },
      overrides: {},
      crossTrainWhenInjured: true,
    },
    pbs: {},
    seasonBests: {},
  };

  // Personal bests from earlier seasons: a little slower than current ability.
  for (const event of EVENT_CODES) {
    if (event === 'XC') continue;
    const relevant = event === specialty || rng.chance(0.6);
    if (!relevant) continue;
    const t = predictPerformance(athlete, event, 1, 0.15).timeSec * rng.range(1.005, 1.03);
    athlete.pbs[event] = Math.round(t * 10) / 10;
  }
  return athlete;
}

export function newGame(options: NewGameOptions): GameState {
  const rng = new Rng(options.seed);
  const size = clamp(Math.round(options.squadSize ?? DEFAULT_SQUAD_SIZE), 2, 20);
  const season = 1;
  const week = 1;
  const absWeek = toAbsWeek(season, week);
  const specialties: EventCode[] = ['1500m', '5000m', '10000m', 'XC'];
  const athletes: Athlete[] = [];
  for (let i = 0; i < size; i++) {
    const sex: Sex = i % 2 === 0 ? 'M' : 'F';
    const specialty = specialties[Math.floor(i / 2) % specialties.length] as EventCode;
    athletes.push(generateAthlete(rng, i, sex, specialty, absWeek));
  }
  const races = generateCalendar(rng, season);
  return {
    schemaVersion: SCHEMA_VERSION,
    squadName: options.squadName.trim() || 'Riverside Harriers',
    seed: options.seed >>> 0,
    rngState: rng.state,
    season,
    week,
    absWeek,
    athletes,
    races,
    inbox: [
      {
        id: 'm0',
        absWeek,
        season,
        week,
        category: 'info',
        title: `Welcome to ${options.squadName.trim() || 'Riverside Harriers'}`,
        body:
          'You coach a squad of eight middle and long distance runners. Set each athlete\'s weekly volume, intensity and strength work, ' +
          'build plans towards target races, and keep the acute:chronic workload ratio out of the danger zone. ' +
          'Injuries cost weeks of training; a well-timed taper is worth 2–3 % on race day.',
        athleteId: null,
        read: false,
      },
    ],
    nextMessageId: 1,
  };
}
