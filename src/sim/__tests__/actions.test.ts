import { describe, expect, it } from 'vitest';
import { gameReducer } from '../actions';
import { advanceWeeks } from '../engine';
import { buildMacrocycle } from '../periodisation';
import { firstAthlete, game } from './helpers';

describe('gameReducer', () => {
  it('sanitises plans the player sets', () => {
    const s = game();
    const id = firstAthlete(s).id;
    const next = gameReducer(s, { type: 'setStandardPlan', athleteId: id, plan: { phase: 'build', volumeKm: 999, qualityShare: -1, strengthSessions: 1 } });
    expect(firstAthlete(next).plan.standard).toEqual({ phase: 'build', volumeKm: 250, qualityShare: 0, strengthSessions: 1 });
  });
  it('ignores plan changes for past weeks and unknown athletes', () => {
    const s = advanceWeeks(game(), 3, false);
    const id = firstAthlete(s).id;
    const plan = { phase: 'base' as const, volumeKm: 50, qualityShare: 0.1, strengthSessions: 1 };
    expect(gameReducer(s, { type: 'setWeekPlan', athleteId: id, absWeek: 0, plan })).toBe(s);
    expect(gameReducer(s, { type: 'setStandardPlan', athleteId: 'nobody', plan })).toBe(s);
  });
  it('applies a macrocycle only to current and future weeks', () => {
    const s = advanceWeeks(game(), 4, false);
    const a = firstAthlete(s);
    const weeks = buildMacrocycle({ startAbsWeek: 0, raceAbsWeek: 20, event: '5000m', currentKm: 70, peakKm: 100, strengthSessions: 1 });
    const next = gameReducer(s, { type: 'applyPlan', athleteId: a.id, weeks });
    const keys = Object.keys(firstAthlete(next).plan.overrides).map(Number);
    expect(Math.min(...keys)).toBe(s.absWeek);
    expect(Math.max(...keys)).toBe(21);
    expect(firstAthlete(gameReducer(next, { type: 'clearOverrides', athleteId: a.id })).plan.overrides).toEqual({});
  });
  it('toggles race entries only for upcoming races', () => {
    let s = game();
    const a = firstAthlete(s);
    const race = s.races[0];
    if (!race) throw new Error('no race');
    s = gameReducer(s, { type: 'toggleEntry', raceId: race.id, athleteId: a.id });
    expect(s.races[0]?.entries).toEqual([a.id]);
    s = gameReducer(s, { type: 'toggleEntry', raceId: race.id, athleteId: a.id });
    expect(s.races[0]?.entries).toEqual([]);
    const later = advanceWeeks(s, race.week + 1, false);
    expect(gameReducer(later, { type: 'toggleEntry', raceId: race.id, athleteId: a.id })).toBe(later);
  });
  it('stops a multi-week advance at the first race or injury', () => {
    let s = game(11);
    const race = s.races[0];
    if (!race) throw new Error('no race');
    s = gameReducer(s, { type: 'toggleEntry', raceId: race.id, athleteId: firstAthlete(s).id });
    const next = gameReducer(s, { type: 'advance', weeks: 20, stopOnEvent: true });
    expect(next.week).toBeLessThanOrEqual(race.week + 1);
  });
  it('marks messages read', () => {
    const s = advanceWeeks(game(), 10, false);
    const all = gameReducer(s, { type: 'markAllRead' });
    expect(all.inbox.every((m) => m.read)).toBe(true);
    const first = s.inbox[0];
    if (!first) throw new Error('empty inbox');
    expect(gameReducer(s, { type: 'markRead', messageId: first.id }).inbox[0]?.read).toBe(true);
  });
});
