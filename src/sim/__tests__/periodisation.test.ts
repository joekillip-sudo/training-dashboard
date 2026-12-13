import { describe, expect, it } from 'vitest';
import { MAX_WEEKLY_RAMP, buildMacrocycle, sanitizePlan, suggestedPeakKm } from '../periodisation';
import { firstAthlete, game } from './helpers';

describe('buildMacrocycle', () => {
  const weeks = buildMacrocycle({ startAbsWeek: 10, raceAbsWeek: 30, event: '5000m', currentKm: 70, peakKm: 110, strengthSessions: 2 });

  it('covers every week to the race plus one recovery week', () => {
    expect(weeks.map((w) => w.absWeek)).toEqual(Array.from({ length: 22 }, (_, i) => 10 + i));
    expect(weeks.at(-2)?.plan.phase).toBe('race');
    expect(weeks.at(-1)?.plan.phase).toBe('recovery');
    expect(weeks.filter((w) => w.plan.phase === 'taper')).toHaveLength(2);
    expect(weeks.filter((w) => w.plan.phase === 'peak')).toHaveLength(3);
  });
  it('never ramps more than 10 % a week from the previous loaded week', () => {
    let prev = 70;
    for (const w of weeks) {
      if (w.plan.phase === 'taper' || w.plan.phase === 'race' || w.plan.phase === 'recovery') continue;
      expect(w.plan.volumeKm).toBeLessThanOrEqual(Math.round(prev * MAX_WEEKLY_RAMP) + 1);
      prev = Math.max(prev, w.plan.volumeKm);
    }
  });
  it('tapers volume while keeping intensity', () => {
    const peak = Math.max(...weeks.filter((w) => w.plan.phase === 'peak').map((w) => w.plan.volumeKm));
    const taper = weeks.filter((w) => w.plan.phase === 'taper');
    for (const t of taper) {
      expect(t.plan.volumeKm).toBeLessThan(peak * 0.8);
      expect(t.plan.qualityShare).toBeGreaterThanOrEqual(0.18);
    }
  });
  it('cannot reach the peak when the lead time is short', () => {
    const short = buildMacrocycle({ startAbsWeek: 0, raceAbsWeek: 4, event: '10000m', currentKm: 40, peakKm: 150, strengthSessions: 1 });
    expect(Math.max(...short.map((w) => w.plan.volumeKm))).toBeLessThan(60);
  });
  it('handles a race this week, a race in the past and zero current volume', () => {
    expect(buildMacrocycle({ startAbsWeek: 5, raceAbsWeek: 5, event: 'XC', currentKm: 80, peakKm: 100, strengthSessions: 1 }).map((w) => w.plan.phase)).toEqual(['race', 'recovery']);
    expect(buildMacrocycle({ startAbsWeek: 5, raceAbsWeek: 2, event: 'XC', currentKm: 80, peakKm: 100, strengthSessions: 1 })).toEqual([]);
    const fromZero = buildMacrocycle({ startAbsWeek: 0, raceAbsWeek: 20, event: '5000m', currentKm: 0, peakKm: 100, strengthSessions: 1 });
    expect(fromZero[0]?.plan.volumeKm).toBeGreaterThan(0);
  });
});

describe('plan helpers', () => {
  it('sanitises out-of-range plans', () => {
    expect(sanitizePlan({ phase: 'base', volumeKm: -5, qualityShare: 2, strengthSessions: 9.7 })).toEqual({ phase: 'base', volumeKm: 0, qualityShare: 0.4, strengthSessions: 3 });
  });
  it('suggests a peak volume within tissue capacity', () => {
    const a = firstAthlete(game());
    const km = suggestedPeakKm(a);
    expect(km).toBeGreaterThan(40);
    expect(km).toBeLessThanOrEqual(40 + 1.2 * a.physiology.durability);
  });
  it('never suggests less than current volume unless capacity forbids it', () => {
    const a = firstAthlete(game());
    const current = a.history.reduce((s, r) => s + r.runKm, 0) / a.history.length;
    const capacity = (40 + 1.2 * a.physiology.durability) * 0.9;
    expect(suggestedPeakKm(a)).toBeGreaterThanOrEqual(Math.min(Math.round(current), Math.round(capacity)));
  });
});
