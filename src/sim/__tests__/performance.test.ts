import { describe, expect, it } from 'vitest';
import { Rng } from '../rng';
import { baseVdot, formModifier, formatTime, placeInField, predictPerformance, simulateField, timeForVdot, vdotForPerformance } from '../performance';
import { firstAthlete, game } from './helpers';

describe('Daniels VDOT model', () => {
  // Reference values from Daniels' Running Formula tables.
  it.each([
    [50, 5000, 19 * 60 + 57],
    [60, 5000, 17 * 60 + 3],
    [70, 5000, 14 * 60 + 55],
    [85, 5000, 12 * 60 + 37],
    [60, 10000, 35 * 60 + 22],
    [60, 1500, 4 * 60 + 36],
  ])('VDOT %i over %i m is within 4 s of the table', (vdot, dist, expected) => {
    expect(Math.abs(timeForVdot(vdot, dist) - expected)).toBeLessThan(4);
  });
  it('round-trips time and VDOT', () => {
    const t = timeForVdot(66, 10000);
    expect(vdotForPerformance(10000, t)).toBeCloseTo(66, 2);
  });
  it('clamps extreme VDOTs instead of failing', () => {
    expect(Number.isFinite(timeForVdot(-10, 5000))).toBe(true);
    expect(timeForVdot(200, 5000)).toBeCloseTo(timeForVdot(95, 5000));
  });
  it('maps aerobic 0–100 to a plausible VDOT range', () => {
    expect(baseVdot(0, 'M')).toBe(35);
    expect(baseVdot(100, 'M')).toBe(85);
    expect(baseVdot(100, 'F')).toBeCloseTo(76.5);
    expect(baseVdot(150, 'M')).toBe(85);
  });
});

describe('form effect', () => {
  it('peaks around +3 % when fresh and never exceeds the bounds', () => {
    expect(formModifier(0.35)).toBeCloseTo(0.03);
    expect(formModifier(0.8)).toBeLessThan(0.03);
    expect(formModifier(0)).toBe(0);
    for (const r of [-5, -1, -0.3, 0.1, 0.5, 5]) {
      expect(formModifier(r)).toBeGreaterThanOrEqual(-0.05);
      expect(formModifier(r)).toBeLessThanOrEqual(0.03);
    }
    expect(formModifier(-0.4)).toBeLessThan(formModifier(0.2));
  });
  it('a fresh athlete is predicted faster than a fatigued one', () => {
    const a = firstAthlete(game());
    expect(predictPerformance(a, '5000m', 1, 0.2).timeSec).toBeLessThan(predictPerformance(a, '5000m', 1, -0.4).timeSec);
  });
});

describe('race fields', () => {
  it('produces sorted rival times and sensible places', () => {
    const field = simulateField(new Rng(1), 'national', 'M', '5000m', 1);
    expect(field.length).toBe(120);
    for (let i = 1; i < field.length; i++) expect(field[i]).toBeGreaterThanOrEqual(field[i - 1] as number);
    expect(placeInField(0, field)).toBe(1);
    expect(placeInField(1e9, field)).toBe(121);
    // A national 5000 m field should be won in roughly 13:30–15:00.
    expect(field[0]).toBeGreaterThan(13 * 60);
    expect(field[0]).toBeLessThan(15 * 60);
  });
});

describe('formatTime', () => {
  it('formats track and road times', () => {
    expect(formatTime(225.04, '1500m')).toBe('3:45.0');
    expect(formatTime(899.6)).toBe('15:00');
    expect(formatTime(3725)).toBe('1:02:05');
    expect(formatTime(Number.NaN)).toBe('–');
  });
});
