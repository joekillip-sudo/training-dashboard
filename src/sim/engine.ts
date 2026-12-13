/**
 * Weekly career loop. `advanceWeek` is a pure function: given the same state it
 * always returns the same next state, because the RNG state lives in the game state.
 */
import { adaptWeek, ageOneYear } from './adaptation';
import { WEEKS_PER_SEASON, generateCalendar, toAbsWeek } from './calendar';
import {
  RETURN_QUALITY_CAP,
  assessInjuryRisk,
  chooseIllness,
  chooseInjury,
  getAilment,
  illnessProbability,
  returnStages,
  returnVolumeFraction,
  rollSeverity,
  type RiskAssessment,
} from './injury';
import { acwr, chronicRunKm, clamp, formRatio, updateBanister, weekLoad } from './load';
import { EVENT_DISTANCE_M, EVENT_LABEL, formatTime, placeInField, predictPerformance, raceDayTime, simulateField } from './performance';
import { planForWeek, sanitizePlan } from './periodisation';
import { Rng } from './rng';
import { HISTORY_WEEKS } from './squad';
import type {
  Athlete,
  AthleteId,
  GameState,
  HealthStatus,
  InboxCategory,
  InboxMessage,
  RaceEvent,
  RaceResultEntry,
  WeekLoadRecord,
  WeeklyPlan,
} from './types';

export const INBOX_LIMIT = 250;
/** Warm-up and cool-down run on race day, on top of the race distance. */
export const RACE_DAY_EXTRA_KM = 5;
export const OVERREACH_FORM = -0.3;
/** Upper bound for one multi-week advance (ten seasons). */
export const MAX_ADVANCE_WEEKS = 520;

/** The training an athlete can actually do this week, given their health. */
export interface TrainingWeek {
  plan: WeeklyPlan;
  runKm: number;
  qualityKm: number;
  crossLoad: number;
  strengthSessions: number;
  /** Notes on how health changed the plan, for the UI. */
  constraint: string | null;
}

export function constrainTraining(athlete: Athlete, rawPlan: WeeklyPlan, raceKm: number): TrainingWeek {
  const plan = sanitizePlan(rawPlan);
  const h = athlete.health;
  switch (h.kind) {
    case 'fit': {
      const runKm = plan.volumeKm + raceKm;
      return {
        plan,
        runKm,
        qualityKm: plan.volumeKm * plan.qualityShare + raceKm,
        crossLoad: 0,
        strengthSessions: plan.strengthSessions,
        constraint: null,
      };
    }
    case 'injured': {
      const ailment = getAilment(h.ailmentId);
      const canCross = athlete.plan.crossTrainWhenInjured && ailment.crossTrainingAllowed;
      // Cross-training keeps roughly half the habitual load, without impact.
      const crossLoad = canCross ? Math.min(athlete.fitness * 0.5, weekLoad(plan.volumeKm, 0, 0, 0)) : 0;
      return {
        plan,
        runKm: 0,
        qualityKm: 0,
        crossLoad,
        strengthSessions: Math.min(plan.strengthSessions, 2),
        constraint: canCross
          ? `Injured (${ailment.name}): no running, cross-training instead.`
          : `Injured (${ailment.name}): complete rest from running.`,
      };
    }
    case 'ill':
      return {
        plan,
        runKm: 0,
        qualityKm: 0,
        crossLoad: 0,
        strengthSessions: 0,
        constraint: `Ill (${getAilment(h.ailmentId).name}): resting.`,
      };
    case 'returning': {
      const cap = h.targetKm * returnVolumeFraction(h.stage, h.totalStages);
      const volume = Math.min(plan.volumeKm, cap);
      const share = Math.min(plan.qualityShare, RETURN_QUALITY_CAP);
      return {
        plan,
        runKm: volume + raceKm,
        qualityKm: volume * share + raceKm,
        crossLoad: 0,
        strengthSessions: plan.strengthSessions,
        constraint:
          volume < plan.volumeKm || share < plan.qualityShare
            ? `Return-to-run stage ${h.stage}/${h.totalStages}: capped at ${Math.round(cap)} km and ${Math.round(RETURN_QUALITY_CAP * 100)} % quality.`
            : null,
      };
    }
  }
}

export function canRace(health: HealthStatus): boolean {
  return health.kind === 'fit' || health.kind === 'returning';
}

export interface WeekProjection {
  training: TrainingWeek;
  load: number;
  acwr: number;
  fitness: number;
  fatigue: number;
  formRatio: number;
  risk: RiskAssessment;
  illnessProbability: number;
}

/** What a planned week would do to an athlete, with no randomness. Used for the plan editor. */
export function projectWeek(athlete: Athlete, plan: WeeklyPlan, absWeek: number, raceKm = 0): WeekProjection {
  const training = constrainTraining(athlete, plan, canRace(athlete.health) ? raceKm : 0);
  const load = weekLoad(training.runKm, training.qualityKm, training.crossLoad, training.strengthSessions);
  const ratio = acwr(load, athlete.history);
  const banister = updateBanister({ fitness: athlete.fitness, fatigue: athlete.fatigue }, load);
  const fr = formRatio(banister.fitness, banister.fatigue);
  const risk = assessInjuryRisk({
    athlete,
    runKm: training.runKm,
    qualityKm: training.qualityKm,
    strengthSessions: training.strengthSessions,
    acwr: ratio,
    formRatio: fr,
    inReturnProtocol: athlete.health.kind === 'returning',
    absWeek,
  });
  const nextOverreach = fr < OVERREACH_FORM ? athlete.overreachWeeks + 1 : athlete.overreachWeeks;
  return {
    training,
    load,
    acwr: ratio,
    fitness: banister.fitness,
    fatigue: banister.fatigue,
    formRatio: fr,
    risk: training.runKm > 0 ? risk : { ...risk, probability: 0 },
    illnessProbability: athlete.health.kind === 'fit' || athlete.health.kind === 'returning' ? illnessProbability(fr, nextOverreach) : 0,
  };
}

interface Draft {
  season: number;
  week: number;
  absWeek: number;
  messages: Omit<InboxMessage, 'id'>[];
}

function message(d: Draft, category: InboxCategory, title: string, body: string, athleteId: AthleteId | null): void {
  d.messages.push({ absWeek: d.absWeek, season: d.season, week: d.week, category, title, body, athleteId, read: false });
}

interface RacePerformance {
  raceId: string;
  athleteId: AthleteId;
  timeSec: number;
  form: number;
}

function stepAthlete(
  athlete: Athlete,
  racesThisWeek: readonly RaceEvent[],
  rng: Rng,
  d: Draft,
): { athlete: Athlete; performances: RacePerformance[]; withdrawnFrom: string[] } {
  const entered = racesThisWeek.filter((r) => r.entries.includes(athlete.id));
  const racing = canRace(athlete.health) ? entered : [];
  const withdrawnFrom = canRace(athlete.health) ? [] : entered.map((r) => r.id);
  for (const r of entered.filter((e) => withdrawnFrom.includes(e.id))) {
    message(d, 'race', `${athlete.name} withdrawn from ${r.name}`, `${athlete.name} is not fit to race this week.`, athlete.id);
  }
  const raceKm = enteredRaceKm(racing, d.season, d.week, athlete.id);

  const projection = projectWeek(athlete, planForWeek(athlete, d.absWeek), d.absWeek, raceKm);
  const { training, load, fitness, fatigue } = projection;
  const fr = projection.formRatio;
  const prevAcwr = athlete.history.at(-1)?.acwr ?? 1;

  let overreachWeeks = athlete.overreachWeeks;
  if (fr < OVERREACH_FORM) overreachWeeks += 1;
  else if (fr > -0.1) overreachWeeks = 0;

  // Races use form after this week's (tapered) load, and the pre-adaptation physiology.
  const raceState: Athlete = { ...athlete, fitness, fatigue, overreachWeeks };
  const performances: RacePerformance[] = racing.map((r) => ({
    raceId: r.id,
    athleteId: athlete.id,
    timeSec: Math.round(raceDayTime(rng, predictPerformance(raceState, r.event, r.courseFactor, fr).timeSec) * 10) / 10,
    form: fr,
  }));

  // Health transitions.
  let health: HealthStatus = athlete.health;
  const injuries = [...athlete.injuries];
  let rolledRisk = 0;
  const preKm = Math.max(chronicRunKm(athlete.history), 20);

  if (athlete.health.kind === 'fit' || athlete.health.kind === 'returning') {
    rolledRisk = projection.risk.probability;
    if (rng.chance(projection.illnessProbability)) {
      const ill = chooseIllness(rng, overreachWeeks);
      const weeks = rng.int(ill.minWeeks, ill.maxWeeks);
      health = { kind: 'ill', ailmentId: ill.id, weeksRemaining: weeks, totalWeeks: weeks, preInjuryKm: preKm };
      message(
        d,
        'illness',
        `${athlete.name}: ${ill.name}`,
        `${ill.description} Expected out for ${weeks} week${weeks === 1 ? '' : 's'}.` +
          (fr < -0.2 ? ' Heavy fatigue left them vulnerable.' : ''),
        athlete.id,
      );
    } else if (training.runKm > 0 && rng.chance(rolledRisk)) {
      const injury = chooseInjury(rng, projection.risk, athlete.injuries);
      const weeks = rollSeverity(rng, injury, athlete.physiology.durability);
      health = {
        kind: 'injured',
        ailmentId: injury.id,
        weeksRemaining: weeks,
        totalWeeks: weeks,
        sinceAbsWeek: d.absWeek,
        preInjuryKm: preKm,
      };
      injuries.push({ ailmentId: injury.id, startAbsWeek: d.absWeek, weeksOut: weeks, season: d.season });
      const top = [...projection.risk.factors].sort((a, b) => b.multiplier - a.multiplier)[0];
      message(
        d,
        'injury',
        `${athlete.name}: ${injury.name}`,
        `${injury.description} Expected out for ${weeks} weeks, then a return-to-run protocol. ` +
          `Injury risk this week was ${(rolledRisk * 100).toFixed(1)} %` +
          (top && top.multiplier > 1.05 ? `, driven mainly by ${top.label.toLowerCase()} (×${top.multiplier.toFixed(2)}).` : '.'),
        athlete.id,
      );
    } else if (athlete.health.kind === 'returning') {
      const h = athlete.health;
      if (h.stage >= h.totalStages) {
        health = { kind: 'fit' };
        message(d, 'return', `${athlete.name} is back in full training`, 'Return-to-run protocol complete. Build volume gradually; ACWR is still measured against the reduced recent load.', athlete.id);
      } else {
        health = { ...h, stage: h.stage + 1 };
      }
    }
  } else if (athlete.health.kind === 'injured') {
    const h = athlete.health;
    if (h.weeksRemaining <= 1) {
      const stages = returnStages(h.totalWeeks);
      health = { kind: 'returning', ailmentId: h.ailmentId, stage: 1, totalStages: stages, targetKm: h.preInjuryKm };
      message(
        d,
        'return',
        `${athlete.name} cleared to start running`,
        `Recovered from ${getAilment(h.ailmentId).name}. A ${stages}-week return-to-run protocol starts next week, capping volume and intensity.`,
        athlete.id,
      );
    } else {
      health = { ...h, weeksRemaining: h.weeksRemaining - 1 };
    }
  } else {
    const h = athlete.health;
    if (h.weeksRemaining <= 1) {
      if (h.totalWeeks >= 2) {
        const stages = h.totalWeeks >= 3 ? 2 : 1;
        health = { kind: 'returning', ailmentId: h.ailmentId, stage: 1, totalStages: stages, targetKm: h.preInjuryKm };
        message(
          d,
          'return',
          `${athlete.name} recovering from illness`,
          `Easing back in over ${stages === 1 ? 'one week' : 'two weeks'}. Time off has lowered chronic load, so a full week straight away would spike ACWR.`,
          athlete.id,
        );
      } else {
        health = { kind: 'fit' };
        message(d, 'return', `${athlete.name} has recovered`, 'Back to normal training after a week off. Keep this week a little lighter: chronic load has dipped.', athlete.id);
      }
    } else {
      health = { ...h, weeksRemaining: h.weeksRemaining - 1 };
    }
  }

  if (projection.acwr > 1.5 && prevAcwr <= 1.5 && training.runKm > 0) {
    message(
      d,
      'warning',
      `${athlete.name}: load spike`,
      `Acute:chronic workload ratio hit ${projection.acwr.toFixed(2)}. Above 1.5, injury risk rises steeply. Hold volume steady until chronic load catches up.`,
      athlete.id,
    );
  }
  if (overreachWeeks === 3) {
    message(
      d,
      'warning',
      `${athlete.name} is overreached`,
      'Three weeks of deep fatigue. Training gains are blunted, illness risk is doubled and race performance is down about 2 %. Schedule a recovery week.',
      athlete.id,
    );
  }

  const physiology = adaptWeek(athlete.physiology, athlete.potential, {
    runKm: training.runKm,
    qualityKm: training.qualityKm,
    crossLoad: training.crossLoad,
    strengthSessions: training.strengthSessions,
    age: athlete.age,
    acwr: projection.acwr,
    formRatio: fr,
    overreachWeeks,
    injured: athlete.health.kind === 'injured' || athlete.health.kind === 'ill',
  });

  const record: WeekLoadRecord = {
    absWeek: d.absWeek,
    runKm: training.runKm,
    qualityKm: training.qualityKm,
    crossLoad: training.crossLoad,
    load,
    acwr: projection.acwr,
    fitness,
    fatigue,
    form: fitness - fatigue,
    injuryRisk: rolledRisk,
    status: athlete.health.kind,
  };

  const overrides = Object.fromEntries(
    Object.entries(athlete.plan.overrides).filter(([w]) => Number(w) > d.absWeek),
  );

  return {
    athlete: {
      ...athlete,
      physiology,
      fitness,
      fatigue,
      overreachWeeks,
      health,
      injuries,
      history: [...athlete.history, record].slice(-HISTORY_WEEKS),
      plan: { ...athlete.plan, overrides },
    },
    performances,
    withdrawnFrom,
  };
}

function scoreRaces(
  races: RaceEvent[],
  athletes: Athlete[],
  performances: RacePerformance[],
  withdrawals: Map<string, AthleteId[]>,
  rng: Rng,
  d: Draft,
): { races: RaceEvent[]; athletes: Athlete[] } {
  const byId = new Map(athletes.map((a) => [a.id, a]));
  const updatedRaces = races.map((race) => {
    if (race.season !== d.season || race.week !== d.week) return race;
    const perfs = performances.filter((p) => p.raceId === race.id);
    const fields = { M: [] as number[], F: [] as number[] };
    for (const sex of ['M', 'F'] as const) {
      if (perfs.some((p) => byId.get(p.athleteId)?.sex === sex)) {
        fields[sex] = simulateField(rng, race.tier, sex, race.event, race.courseFactor);
      }
    }
    const results: RaceResultEntry[] = perfs.map((p) => {
      const athlete = byId.get(p.athleteId);
      if (!athlete) throw new Error(`Race entry for unknown athlete ${p.athleteId}`);
      const field = fields[athlete.sex];
      const prevPb = athlete.pbs[race.event];
      // XC courses vary too much for a PB to mean anything.
      const isPb = race.event !== 'XC' && (prevPb === undefined || p.timeSec < prevPb);
      return { athleteId: p.athleteId, timeSec: p.timeSec, place: placeInField(p.timeSec, field), fieldSize: field.length + 1, isPb, form: p.form };
    });
    results.sort((a, b) => a.timeSec - b.timeSec);

    for (const r of results) {
      const athlete = byId.get(r.athleteId);
      if (!athlete) continue;
      const pbs = r.isPb ? { ...athlete.pbs, [race.event]: r.timeSec } : athlete.pbs;
      const sb = athlete.seasonBests[race.event];
      const seasonBests = sb === undefined || r.timeSec < sb ? { ...athlete.seasonBests, [race.event]: r.timeSec } : athlete.seasonBests;
      byId.set(athlete.id, { ...athlete, pbs, seasonBests });
    }
    if (results.length > 0) {
      const lines = results.map((r) => {
        const a = byId.get(r.athleteId);
        return `${a?.name ?? r.athleteId}: ${formatTime(r.timeSec, race.event)}, ${ordinal(r.place)} of ${r.fieldSize}${r.isPb ? ' (PB)' : ''}`;
      });
      message(d, 'race', `Results: ${race.name}`, `${EVENT_LABEL[race.event]}. ${lines.join('; ')}.`, null);
    }
    return { ...race, results, withdrawn: withdrawals.get(race.id) ?? [] };
  });
  return { races: updatedRaces, athletes: athletes.map((a) => byId.get(a.id) ?? a) };
}

export function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

function seasonReview(athletes: Athlete[], season: number, d: Draft): void {
  const injuries = athletes.reduce((s, a) => s + a.injuries.filter((i) => i.season === season).length, 0);
  const weeksLost = athletes.reduce((s, a) => s + a.injuries.filter((i) => i.season === season).reduce((t, i) => t + i.weeksOut, 0), 0);
  const pbCount = athletes.reduce((s, a) => s + Object.keys(a.seasonBests).filter((e) => a.seasonBests[e as keyof typeof a.seasonBests] === a.pbs[e as keyof typeof a.pbs]).length, 0);
  message(
    d,
    'season',
    `Season ${season} review`,
    `${injuries} time-loss injur${injuries === 1 ? 'y' : 'ies'} costing ${weeksLost} athlete-weeks, and ${pbCount} personal best${pbCount === 1 ? '' : 's'} set. ` +
      `Everyone is a year older: athletes over 30 lose some aerobic capacity and speed, and the youngest have the most room to improve.`,
    null,
  );
}

/** Simulates one week for the whole squad. Pure: returns a new state. */
export function advanceWeek(state: GameState): GameState {
  const rng = new Rng(state.rngState);
  const absWeek = toAbsWeek(state.season, state.week);
  const d: Draft = { season: state.season, week: state.week, absWeek, messages: [] };
  const racesThisWeek = state.races.filter((r) => r.season === state.season && r.week === state.week && r.results === null);

  const performances: RacePerformance[] = [];
  const withdrawals = new Map<string, AthleteId[]>();
  let athletes = state.athletes.map((a) => {
    const out = stepAthlete(a, racesThisWeek, rng, d);
    performances.push(...out.performances);
    for (const raceId of out.withdrawnFrom) withdrawals.set(raceId, [...(withdrawals.get(raceId) ?? []), a.id]);
    return out.athlete;
  });

  let races = state.races;
  if (racesThisWeek.length > 0) {
    const scored = scoreRaces(state.races, athletes, performances, withdrawals, rng, d);
    races = scored.races;
    athletes = scored.athletes;
  }

  let season = state.season;
  let week = state.week + 1;
  if (week > WEEKS_PER_SEASON) {
    seasonReview(athletes, season, d);
    season += 1;
    week = 1;
    athletes = athletes.map((a) => {
      const age = a.age + 1;
      const aged = ageOneYear(a.physiology, a.potential, age);
      return { ...a, age, physiology: aged.phys, potential: aged.potential, seasonBests: {} };
    });
    // Keep last season's results for reference alongside the new calendar.
    races = [...races.filter((r) => r.season === season - 1), ...generateCalendar(rng, season)];
  }

  let nextId = state.nextMessageId;
  const newMessages: InboxMessage[] = d.messages.map((m) => ({ ...m, id: `m${nextId++}` }));
  return {
    ...state,
    rngState: rng.state,
    season,
    week,
    absWeek: toAbsWeek(season, week),
    athletes,
    races,
    inbox: [...newMessages.reverse(), ...state.inbox].slice(0, INBOX_LIMIT),
    nextMessageId: nextId,
  };
}

/** Advances up to `maxWeeks`, stopping after any week that had races or new injuries, if asked. */
export function advanceWeeks(state: GameState, maxWeeks: number, stopOnEvent: boolean): GameState {
  let s = state;
  const n = clamp(Math.floor(maxWeeks), 0, MAX_ADVANCE_WEEKS);
  for (let i = 0; i < n; i++) {
    const before = s;
    s = advanceWeek(s);
    if (stopOnEvent && hasStopEvent(before, s)) break;
  }
  return s;
}

function hasStopEvent(before: GameState, after: GameState): boolean {
  const fresh = after.inbox.slice(0, after.nextMessageId - before.nextMessageId);
  return fresh.some((m) => m.category === 'injury' || m.category === 'illness' || m.category === 'race' || m.category === 'season');
}

/** Races in the current season that are still to come. */
export function upcomingRaces(state: Pick<GameState, 'races' | 'season' | 'week'>): RaceEvent[] {
  return state.races.filter((r) => r.season === state.season && r.week >= state.week && r.results === null);
}

/** Race km (race plus warm-up and cool-down) an athlete is entered for in a given week. */
export function enteredRaceKm(races: readonly RaceEvent[], season: number, week: number, athleteId: AthleteId): number {
  return races
    .filter((r) => r.season === season && r.week === week && r.results === null && r.entries.includes(athleteId))
    .reduce((s, r) => s + EVENT_DISTANCE_M[r.event] / 1000 + RACE_DAY_EXTRA_KM, 0);
}
