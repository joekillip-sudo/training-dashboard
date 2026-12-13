import { describe, expect, it } from 'vitest';
import { gameReducer } from '../actions';
import { WEEKS_PER_SEASON } from '../calendar';
import { advanceWeek, advanceWeeks, constrainTraining, projectWeek } from '../engine';
import { HISTORY_WEEKS } from '../squad';
import { serialize } from '../schema';
import type { Athlete, GameState } from '../types';
import { firstAthlete, game, withPlan } from './helpers';

function injure(a: Athlete, weeks = 3): Athlete {
  return { ...a, health: { kind: 'injured', ailmentId: 'calf', weeksRemaining: weeks, totalWeeks: weeks, sinceAbsWeek: 0, preInjuryKm: 80 } };
}

describe('advanceWeek', () => {
  it('is deterministic for a given seed', () => {
    const a = advanceWeeks(game(99), 30, false);
    const b = advanceWeeks(game(99), 30, false);
    expect(serialize(a)).toBe(serialize(b));
    expect(serialize(advanceWeeks(game(100), 30, false))).not.toBe(serialize(a));
  });

  it('does not mutate the input state', () => {
    const s = game();
    const before = serialize(s);
    advanceWeek(s);
    expect(serialize(s)).toBe(before);
  });

  it('moves the calendar and records one history week per athlete', () => {
    const s = game();
    const next = advanceWeek(s);
    expect(next.week).toBe(2);
    expect(next.absWeek).toBe(1);
    for (let i = 0; i < s.athletes.length; i++) {
      expect(next.athletes[i]?.history.length).toBe((s.athletes[i]?.history.length ?? 0) + 1);
    }
  });

  it('an injured athlete does no running and only cross-trains if allowed', () => {
    const s = game();
    const a = injure(firstAthlete(s));
    expect(constrainTraining(a, a.plan.standard, 0).runKm).toBe(0);
    expect(constrainTraining(a, a.plan.standard, 0).crossLoad).toBeGreaterThan(0);
    const resting = { ...a, plan: { ...a.plan, crossTrainWhenInjured: false } };
    expect(constrainTraining(resting, a.plan.standard, 0).crossLoad).toBe(0);
  });

  it('runs an injury through the return-to-run protocol back to full fitness', () => {
    let s: GameState = { ...game(), athletes: game().athletes.map((a, i) => (i === 0 ? injure(a, 2) : a)) };
    const id = firstAthlete(s).id;
    const seen = new Set<string>();
    for (let w = 0; w < 12; w++) {
      s = advanceWeek(s);
      const a = s.athletes.find((x) => x.id === id);
      if (a) seen.add(a.health.kind);
    }
    expect(seen.has('returning')).toBe(true);
    // Return stages cap running volume.
    expect(s.inbox.some((m) => m.category === 'return' && m.athleteId === id)).toBe(true);
  });

  it('caps returning volume and intensity', () => {
    const a: Athlete = { ...firstAthlete(game()), health: { kind: 'returning', ailmentId: 'calf', stage: 1, totalStages: 3, targetKm: 100 } };
    const t = constrainTraining(a, { phase: 'peak', volumeKm: 150, qualityShare: 0.3, strengthSessions: 1 }, 0);
    expect(t.runKm).toBeLessThan(60);
    expect(t.qualityKm / t.runKm).toBeLessThanOrEqual(0.08 + 1e-9);
    expect(t.constraint).toMatch(/Return-to-run/);
  });

  it('withdraws injured athletes from races and scores the rest', () => {
    let s = game(5);
    const race = s.races.find((r) => r.week === 3);
    if (!race) throw new Error('no week 3 race');
    const [a0, a1] = s.athletes;
    if (!a0 || !a1) throw new Error('need two athletes');
    s = gameReducer(s, { type: 'toggleEntry', raceId: race.id, athleteId: a0.id });
    s = gameReducer(s, { type: 'toggleEntry', raceId: race.id, athleteId: a1.id });
    s = { ...s, athletes: s.athletes.map((a) => (a.id === a1.id ? injure(a, 10) : a)) };
    s = advanceWeeks(s, 3, false);
    const done = s.races.find((r) => r.id === race.id);
    expect(done?.results?.map((r) => r.athleteId)).toEqual([a0.id]);
    expect(done?.withdrawn).toEqual([a1.id]);
    const result = done?.results?.[0];
    expect(result?.place).toBeGreaterThanOrEqual(1);
    expect(result?.place).toBeLessThanOrEqual(result?.fieldSize ?? 0);
  });

  it('extreme training causes far more injuries than sensible training', () => {
    const count = (s: GameState) => s.athletes.reduce((t, a) => t + a.injuries.length, 0);
    let reckless = 0;
    let sensible = 0;
    for (const seed of [1, 2, 3]) {
      reckless += count(advanceWeeks(withPlan(game(seed), { phase: 'peak', volumeKm: 220, qualityShare: 0.38, strengthSessions: 0 }), 26, false));
      sensible += count(advanceWeeks(game(seed), 26, false));
    }
    expect(reckless).toBeGreaterThan(sensible * 2);
  });

  it('zero training causes no injuries but loses fitness', () => {
    const start = game(8);
    const s = advanceWeeks(withPlan(start, { phase: 'recovery', volumeKm: 0, qualityShare: 0, strengthSessions: 0 }), 12, false);
    expect(s.athletes.every((a) => a.injuries.length === 0)).toBe(true);
    s.athletes.forEach((a, i) => expect(a.physiology.aerobic).toBeLessThan(start.athletes[i]?.physiology.aerobic ?? 0));
  });

  it('a taper produces positive form on race week', () => {
    const a = firstAthlete(game());
    const tapered = { ...a, fitness: 130, fatigue: 130 };
    const p = projectWeek(tapered, { phase: 'race', volumeKm: 50, qualityShare: 0.2, strengthSessions: 0 }, 6);
    expect(p.formRatio).toBeGreaterThan(0.1);
  });
});

describe('multi-season rollover', () => {
  const seasons = 3;
  const start = game(2024);
  const end = advanceWeeks(start, WEEKS_PER_SEASON * seasons, false);

  it('advances seasons and ages every athlete', () => {
    expect(end.season).toBe(1 + seasons);
    expect(end.week).toBe(1);
    end.athletes.forEach((a, i) => expect(a.age).toBe((start.athletes[i]?.age ?? 0) + seasons));
  });
  it('generates a fresh calendar and keeps only the previous season', () => {
    const seasonsPresent = new Set(end.races.map((r) => r.season));
    expect([...seasonsPresent].sort()).toEqual([seasons, seasons + 1]);
    expect(end.races.filter((r) => r.season === end.season).every((r) => r.results === null && r.entries.length === 0)).toBe(true);
  });
  it('bounds history and inbox size', () => {
    expect(end.athletes.every((a) => a.history.length <= HISTORY_WEEKS)).toBe(true);
    expect(end.inbox.filter((m) => m.category === 'season')).toHaveLength(seasons);
    expect(new Set(end.inbox.map((m) => m.id)).size).toBe(end.inbox.length);
  });
  it('keeps every number finite and in range', () => {
    for (const a of end.athletes) {
      for (const v of Object.values(a.physiology)) {
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(1);
        expect(v).toBeLessThanOrEqual(100);
      }
      expect(Number.isFinite(a.fitness) && Number.isFinite(a.fatigue)).toBe(true);
    }
  });
});

describe('illness recovery', () => {
  it('eases a two-week illness back through a return stage instead of straight to full load', () => {
    const base = game(3);
    const a = { ...firstAthlete(base), health: { kind: 'ill' as const, ailmentId: 'urti', weeksRemaining: 1, totalWeeks: 2, preInjuryKm: 90 } };
    const next = advanceWeek({ ...base, athletes: [a, ...base.athletes.slice(1)] });
    expect(firstAthlete(next).health.kind).toBe('returning');
  });
});
