import { describe, expect, it } from 'vitest';
import { WEEKS_PER_SEASON, fromAbsWeek, generateCalendar, monthOfWeek, toAbsWeek } from '../calendar';
import { Rng } from '../rng';

describe('calendar', () => {
  it('round-trips season/week and absolute weeks, including pre-season history', () => {
    for (let abs = -60; abs < 300; abs++) {
      const { season, week } = fromAbsWeek(abs);
      expect(week).toBeGreaterThanOrEqual(1);
      expect(week).toBeLessThanOrEqual(WEEKS_PER_SEASON);
      expect(toAbsWeek(season, week)).toBe(abs);
    }
    expect(fromAbsWeek(-5)).toEqual({ season: 0, week: 48 });
  });
  it('generates races inside the season with unique ids and sane course factors', () => {
    const races = generateCalendar(new Rng(1), 3);
    expect(new Set(races.map((r) => r.id)).size).toBe(races.length);
    for (const r of races) {
      expect(r.week).toBeGreaterThanOrEqual(1);
      expect(r.week).toBeLessThanOrEqual(WEEKS_PER_SEASON);
      expect(r.courseFactor).toBeGreaterThanOrEqual(1);
      expect(r.courseFactor).toBeLessThan(1.15);
      if (r.event !== 'XC') expect(r.courseFactor).toBe(1);
    }
  });
  it('maps weeks to months starting in October', () => {
    expect(monthOfWeek(1)).toBe('Oct');
    expect(monthOfWeek(52)).toBe('Sep');
  });
});
