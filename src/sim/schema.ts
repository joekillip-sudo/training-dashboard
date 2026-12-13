/**
 * Save serialisation and validation. Saves come from localStorage or a file the
 * player imports, so they are untrusted: every field the simulation reads is
 * checked before a save is accepted.
 */
import type {
  Athlete,
  GameState,
  HealthStatus,
  InboxMessage,
  RaceEvent,
  WeekLoadRecord,
  WeeklyPlan,
} from './types';
import { EVENT_CODES, PHASES } from './types';

export const SCHEMA_VERSION = 1;

export type LoadResult = { ok: true; state: GameState } | { ok: false; error: string };

export function serialize(state: GameState): string {
  return JSON.stringify(state);
}

class SaveError extends Error {}

type Obj = Record<string, unknown>;

function obj(v: unknown, path: string): Obj {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SaveError(`${path} should be an object`);
  return v as Obj;
}
function arr(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) throw new SaveError(`${path} should be a list`);
  return v;
}
function num(v: unknown, path: string, min = -Infinity, max = Infinity): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new SaveError(`${path} should be a number`);
  if (v < min || v > max) throw new SaveError(`${path} is out of range (${v})`);
  return v;
}
function str(v: unknown, path: string): string {
  if (typeof v !== 'string') throw new SaveError(`${path} should be text`);
  return v;
}
function bool(v: unknown, path: string): boolean {
  if (typeof v !== 'boolean') throw new SaveError(`${path} should be true or false`);
  return v;
}
function oneOf<T extends string>(v: unknown, options: readonly T[], path: string): T {
  if (typeof v !== 'string' || !(options as readonly string[]).includes(v)) {
    throw new SaveError(`${path} should be one of ${options.join(', ')}`);
  }
  return v as T;
}

function plan(v: unknown, path: string): WeeklyPlan {
  const o = obj(v, path);
  return {
    phase: oneOf(o.phase, PHASES, `${path}.phase`),
    volumeKm: num(o.volumeKm, `${path}.volumeKm`, 0, 1000),
    qualityShare: num(o.qualityShare, `${path}.qualityShare`, 0, 1),
    strengthSessions: num(o.strengthSessions, `${path}.strengthSessions`, 0, 10),
  };
}

function health(v: unknown, path: string): HealthStatus {
  const o = obj(v, path);
  const kind = oneOf(o.kind, ['fit', 'injured', 'returning', 'ill'] as const, `${path}.kind`);
  switch (kind) {
    case 'fit':
      return { kind };
    case 'injured':
      return {
        kind,
        ailmentId: str(o.ailmentId, `${path}.ailmentId`),
        weeksRemaining: num(o.weeksRemaining, `${path}.weeksRemaining`, 0),
        totalWeeks: num(o.totalWeeks, `${path}.totalWeeks`, 1),
        sinceAbsWeek: num(o.sinceAbsWeek, `${path}.sinceAbsWeek`),
        preInjuryKm: num(o.preInjuryKm, `${path}.preInjuryKm`, 0),
      };
    case 'returning':
      return {
        kind,
        ailmentId: str(o.ailmentId, `${path}.ailmentId`),
        stage: num(o.stage, `${path}.stage`, 1),
        totalStages: num(o.totalStages, `${path}.totalStages`, 1),
        targetKm: num(o.targetKm, `${path}.targetKm`, 0),
      };
    case 'ill':
      return {
        kind,
        ailmentId: str(o.ailmentId, `${path}.ailmentId`),
        weeksRemaining: num(o.weeksRemaining, `${path}.weeksRemaining`, 0),
        totalWeeks: num(o.totalWeeks, `${path}.totalWeeks`, 1),
        preInjuryKm: num(o.preInjuryKm, `${path}.preInjuryKm`, 0),
      };
  }
}

function record(v: unknown, path: string): WeekLoadRecord {
  const o = obj(v, path);
  return {
    absWeek: num(o.absWeek, `${path}.absWeek`),
    runKm: num(o.runKm, `${path}.runKm`, 0),
    qualityKm: num(o.qualityKm, `${path}.qualityKm`, 0),
    crossLoad: num(o.crossLoad, `${path}.crossLoad`, 0),
    load: num(o.load, `${path}.load`, 0),
    acwr: num(o.acwr, `${path}.acwr`, 0),
    fitness: num(o.fitness, `${path}.fitness`),
    fatigue: num(o.fatigue, `${path}.fatigue`),
    form: num(o.form, `${path}.form`),
    injuryRisk: num(o.injuryRisk, `${path}.injuryRisk`, 0, 1),
    status: oneOf(o.status, ['fit', 'injured', 'returning', 'ill'] as const, `${path}.status`),
  };
}

function times(v: unknown, path: string): Partial<Record<(typeof EVENT_CODES)[number], number>> {
  const o = obj(v, path);
  const out: Partial<Record<(typeof EVENT_CODES)[number], number>> = {};
  for (const [k, t] of Object.entries(o)) out[oneOf(k, EVENT_CODES, `${path} key`)] = num(t, `${path}.${k}`, 0);
  return out;
}

function athlete(v: unknown, path: string): Athlete {
  const o = obj(v, path);
  const phys = obj(o.physiology, `${path}.physiology`);
  const pot = obj(o.potential, `${path}.potential`);
  const p = obj(o.plan, `${path}.plan`);
  const overrides: Record<number, WeeklyPlan> = {};
  for (const [k, w] of Object.entries(obj(p.overrides, `${path}.plan.overrides`))) {
    overrides[num(Number(k), `${path}.plan.overrides key`)] = plan(w, `${path}.plan.overrides.${k}`);
  }
  return {
    id: str(o.id, `${path}.id`),
    name: str(o.name, `${path}.name`),
    sex: oneOf(o.sex, ['M', 'F'] as const, `${path}.sex`),
    age: num(o.age, `${path}.age`, 14, 60),
    specialty: oneOf(o.specialty, EVENT_CODES, `${path}.specialty`),
    physiology: {
      aerobic: num(phys.aerobic, `${path}.physiology.aerobic`, 0, 100),
      threshold: num(phys.threshold, `${path}.physiology.threshold`, 0, 100),
      speed: num(phys.speed, `${path}.physiology.speed`, 0, 100),
      durability: num(phys.durability, `${path}.physiology.durability`, 0, 100),
    },
    potential: {
      aerobic: num(pot.aerobic, `${path}.potential.aerobic`, 0, 100),
      threshold: num(pot.threshold, `${path}.potential.threshold`, 0, 100),
      speed: num(pot.speed, `${path}.potential.speed`, 0, 100),
    },
    fitness: num(o.fitness, `${path}.fitness`, 0),
    fatigue: num(o.fatigue, `${path}.fatigue`, 0),
    history: arr(o.history, `${path}.history`).map((r, i) => record(r, `${path}.history[${i}]`)),
    health: health(o.health, `${path}.health`),
    injuries: arr(o.injuries, `${path}.injuries`).map((r, i) => {
      const io = obj(r, `${path}.injuries[${i}]`);
      return {
        ailmentId: str(io.ailmentId, `${path}.injuries[${i}].ailmentId`),
        startAbsWeek: num(io.startAbsWeek, `${path}.injuries[${i}].startAbsWeek`),
        weeksOut: num(io.weeksOut, `${path}.injuries[${i}].weeksOut`, 0),
        season: num(io.season, `${path}.injuries[${i}].season`, 1),
      };
    }),
    overreachWeeks: num(o.overreachWeeks, `${path}.overreachWeeks`, 0),
    plan: {
      standard: plan(p.standard, `${path}.plan.standard`),
      overrides,
      crossTrainWhenInjured: bool(p.crossTrainWhenInjured, `${path}.plan.crossTrainWhenInjured`),
    },
    pbs: times(o.pbs, `${path}.pbs`),
    seasonBests: times(o.seasonBests, `${path}.seasonBests`),
  };
}

function race(v: unknown, path: string): RaceEvent {
  const o = obj(v, path);
  const results =
    o.results === null
      ? null
      : arr(o.results, `${path}.results`).map((r, i) => {
          const ro = obj(r, `${path}.results[${i}]`);
          return {
            athleteId: str(ro.athleteId, `${path}.results[${i}].athleteId`),
            timeSec: num(ro.timeSec, `${path}.results[${i}].timeSec`, 0),
            place: num(ro.place, `${path}.results[${i}].place`, 1),
            fieldSize: num(ro.fieldSize, `${path}.results[${i}].fieldSize`, 1),
            isPb: bool(ro.isPb, `${path}.results[${i}].isPb`),
            form: num(ro.form, `${path}.results[${i}].form`),
          };
        });
  return {
    id: str(o.id, `${path}.id`),
    name: str(o.name, `${path}.name`),
    event: oneOf(o.event, EVENT_CODES, `${path}.event`),
    tier: oneOf(o.tier, ['club', 'regional', 'national', 'international'] as const, `${path}.tier`),
    week: num(o.week, `${path}.week`, 1, 52),
    season: num(o.season, `${path}.season`, 1),
    courseFactor: num(o.courseFactor, `${path}.courseFactor`, 0.9, 1.5),
    entries: arr(o.entries, `${path}.entries`).map((e, i) => str(e, `${path}.entries[${i}]`)),
    results,
    withdrawn: arr(o.withdrawn, `${path}.withdrawn`).map((e, i) => str(e, `${path}.withdrawn[${i}]`)),
  };
}

function inboxMessage(v: unknown, path: string): InboxMessage {
  const o = obj(v, path);
  return {
    id: str(o.id, `${path}.id`),
    absWeek: num(o.absWeek, `${path}.absWeek`),
    season: num(o.season, `${path}.season`, 1),
    week: num(o.week, `${path}.week`, 1, 52),
    category: oneOf(o.category, ['injury', 'return', 'illness', 'race', 'warning', 'season', 'info'] as const, `${path}.category`),
    title: str(o.title, `${path}.title`),
    body: str(o.body, `${path}.body`),
    athleteId: o.athleteId === null ? null : str(o.athleteId, `${path}.athleteId`),
    read: bool(o.read, `${path}.read`),
  };
}

export function validateState(v: unknown): GameState {
  const o = obj(v, 'save');
  const version = num(o.schemaVersion, 'schemaVersion');
  if (version !== SCHEMA_VERSION) {
    throw new SaveError(`This save uses format version ${version}; this build reads version ${SCHEMA_VERSION}.`);
  }
  const athletes = arr(o.athletes, 'athletes').map((a, i) => athlete(a, `athletes[${i}]`));
  if (athletes.length === 0) throw new SaveError('The save has no athletes');
  const ids = new Set(athletes.map((a) => a.id));
  if (ids.size !== athletes.length) throw new SaveError('Athlete ids are not unique');
  const races = arr(o.races, 'races').map((r, i) => race(r, `races[${i}]`));
  for (const r of races) {
    for (const id of r.entries) if (!ids.has(id)) throw new SaveError(`Race ${r.id} lists unknown athlete ${id}`);
  }
  return {
    schemaVersion: version,
    squadName: str(o.squadName, 'squadName'),
    seed: num(o.seed, 'seed', 0, 0xffffffff),
    rngState: num(o.rngState, 'rngState', 0, 0xffffffff),
    season: num(o.season, 'season', 1),
    week: num(o.week, 'week', 1, 52),
    absWeek: num(o.absWeek, 'absWeek', 0),
    athletes,
    races,
    inbox: arr(o.inbox, 'inbox').map((m, i) => inboxMessage(m, `inbox[${i}]`)),
    nextMessageId: num(o.nextMessageId, 'nextMessageId', 0),
  };
}

export function deserialize(text: string): LoadResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'The save is not valid JSON.' };
  }
  try {
    return { ok: true, state: validateState(parsed) };
  } catch (e) {
    if (e instanceof SaveError) return { ok: false, error: e.message };
    throw e;
  }
}
