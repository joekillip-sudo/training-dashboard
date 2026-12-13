/**
 * Domain types for the squad simulation.
 *
 * Everything in `src/sim` is pure TypeScript with no React or DOM imports, so the
 * simulation is deterministic (given a seed) and testable on its own.
 */

export type AthleteId = string;
export type Sex = 'M' | 'F';

/** Events the squad races. XC is run over a nominal 10 km course with a terrain factor. */
export type EventCode = '1500m' | '5000m' | '10000m' | 'XC';
export const EVENT_CODES: readonly EventCode[] = ['1500m', '5000m', '10000m', 'XC'];

/** Training phase labels used by the periodisation planner. */
export type Phase = 'base' | 'build' | 'peak' | 'taper' | 'race' | 'recovery';
export const PHASES: readonly Phase[] = ['base', 'build', 'peak', 'taper', 'race', 'recovery'];

/** Trainable physiological qualities, each on a 0–100 scale. */
export interface Physiology {
  /** Aerobic capacity (VO2max plus running economy). Sets the athlete's VDOT. */
  aerobic: number;
  /** Lactate threshold development: sustaining a high fraction of VO2max for longer races. */
  threshold: number;
  /** Anaerobic and neuromuscular speed. Matters most over 1500 m. */
  speed: number;
  /** Musculoskeletal robustness: how much running the bones and tendons tolerate. */
  durability: number;
}

/** Genetic ceilings. Durability has no ceiling apart from the hard 0–100 scale. */
export type Potential = Pick<Physiology, 'aerobic' | 'threshold' | 'speed'>;

/** One planned training week. */
export interface WeeklyPlan {
  phase: Phase;
  /** Planned running distance in km. */
  volumeKm: number;
  /** Share of the volume run at threshold pace or faster, 0–0.4. */
  qualityShare: number;
  /** Strength and conditioning sessions, 0–3. */
  strengthSessions: number;
}

/** What actually happened in a week, after injury and illness constraints. */
export interface WeekLoadRecord {
  /** Absolute week index since the save began (0-based). */
  absWeek: number;
  /** Running distance actually covered. */
  runKm: number;
  /** Portion of `runKm` at threshold pace or faster, including racing. */
  qualityKm: number;
  /** Cross-training sessions converted to load units. */
  crossLoad: number;
  /** Total weighted load in load units (LU). */
  load: number;
  /** Acute:chronic workload ratio at the end of the week. */
  acwr: number;
  /** Fitness, fatigue and form after the week (Banister impulse–response). */
  fitness: number;
  fatigue: number;
  form: number;
  /** Probability of a new injury that was rolled this week (0–1). */
  injuryRisk: number;
  status: HealthStatus['kind'];
}

export type AilmentCategory = 'bone' | 'tendon' | 'muscle' | 'joint' | 'illness';
/** What mainly drives an ailment: total volume, intensity, or general overload. */
export type AilmentDriver = 'volume' | 'intensity' | 'overload' | 'fatigue';

export interface AilmentDef {
  id: string;
  name: string;
  category: AilmentCategory;
  driver: AilmentDriver;
  /** Time-loss range in weeks, inclusive. */
  minWeeks: number;
  maxWeeks: number;
  /** Whether pool running or cycling is allowed while out. */
  crossTrainingAllowed: boolean;
  /** Relative frequency among injuries with the same driver. */
  baseWeight: number;
  description: string;
}

export type HealthStatus =
  | { kind: 'fit' }
  | {
      kind: 'injured';
      ailmentId: string;
      weeksRemaining: number;
      totalWeeks: number;
      sinceAbsWeek: number;
      /** Chronic running km before the injury: the return-to-run protocol rebuilds towards it. */
      preInjuryKm: number;
    }
  | {
      kind: 'returning';
      ailmentId: string;
      /** Stage of the return-to-run protocol, 1-based. */
      stage: number;
      totalStages: number;
      /** Running volume the protocol is rebuilding towards (pre-injury chronic km). */
      targetKm: number;
    }
  | { kind: 'ill'; ailmentId: string; weeksRemaining: number; totalWeeks: number; preInjuryKm: number };

export interface InjuryRecord {
  ailmentId: string;
  startAbsWeek: number;
  weeksOut: number;
  season: number;
}

export interface AthletePlan {
  /** Used for any week with no override. */
  standard: WeeklyPlan;
  /** Keyed by absolute week. */
  overrides: Record<number, WeeklyPlan>;
  /** Cross-train (pool running, bike) when injured, if the injury allows it. */
  crossTrainWhenInjured: boolean;
}

export interface Athlete {
  id: AthleteId;
  name: string;
  sex: Sex;
  age: number;
  specialty: EventCode;
  physiology: Physiology;
  potential: Potential;
  /** Banister fitness (long time constant), in load units per week. */
  fitness: number;
  /** Banister fatigue (short time constant), in load units per week. */
  fatigue: number;
  /** Weekly load history, newest last, capped at HISTORY_WEEKS. */
  history: WeekLoadRecord[];
  health: HealthStatus;
  injuries: InjuryRecord[];
  /** Consecutive weeks spent deeply fatigued (non-functional overreaching builds up). */
  overreachWeeks: number;
  plan: AthletePlan;
  /** Personal bests in seconds. */
  pbs: Partial<Record<EventCode, number>>;
  /** Season bests in seconds for the current season. */
  seasonBests: Partial<Record<EventCode, number>>;
}

export type RaceTier = 'club' | 'regional' | 'national' | 'international';

export interface RaceResultEntry {
  athleteId: AthleteId;
  timeSec: number;
  place: number;
  fieldSize: number;
  isPb: boolean;
  /** Form at the start line, for the post-race report. */
  form: number;
}

export interface RaceEvent {
  id: string;
  name: string;
  event: EventCode;
  tier: RaceTier;
  /** Week of the season, 1–52. */
  week: number;
  season: number;
  /** XC course difficulty as a time multiplier (1.0 on the track and road). */
  courseFactor: number;
  entries: AthleteId[];
  results: RaceResultEntry[] | null;
  /** Athletes withdrawn through injury or illness on race day. */
  withdrawn: AthleteId[];
}

export type InboxCategory = 'injury' | 'return' | 'illness' | 'race' | 'warning' | 'season' | 'info';

export interface InboxMessage {
  id: string;
  absWeek: number;
  season: number;
  week: number;
  category: InboxCategory;
  title: string;
  body: string;
  athleteId: AthleteId | null;
  read: boolean;
}

export interface GameState {
  schemaVersion: number;
  squadName: string;
  seed: number;
  /** Current RNG state, saved so a reload continues the same sequence. */
  rngState: number;
  season: number;
  /** Week of the season, 1–52. The week about to be simulated. */
  week: number;
  /** Weeks simulated since the save began. */
  absWeek: number;
  athletes: Athlete[];
  races: RaceEvent[];
  inbox: InboxMessage[];
  /** Counter for inbox ids. */
  nextMessageId: number;
}
