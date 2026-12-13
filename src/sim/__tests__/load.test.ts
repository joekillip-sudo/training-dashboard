import { describe, expect, it } from 'vitest';
import { ACWR_CAP, MIN_CHRONIC_LU, acwr, acwrZone, chronicLoad, formRatio, formZone, updateBanister, weekLoad } from '../load';
import type { WeekLoadRecord } from '../types';

function rec(load: number, absWeek = 0): WeekLoadRecord {
  return { absWeek, runKm: load, qualityKm: 0, crossLoad: 0, load, acwr: 1, fitness: load, fatigue: load, form: 0, injuryRisk: 0, status: 'fit' };
}

describe('weekLoad', () => {
  it('weights quality km above easy km and adds strength', () => {
    expect(weekLoad(100, 0, 0, 0)).toBe(100);
    expect(weekLoad(100, 20, 0, 0)).toBeCloseTo(80 + 44);
    expect(weekLoad(0, 0, 0, 2)).toBe(24);
  });
  it('clamps impossible inputs', () => {
    expect(weekLoad(-50, 10, -5, -1)).toBe(0);
    // Quality cannot exceed total running.
    expect(weekLoad(10, 50, 0, 0)).toBeCloseTo(22);
  });
});

describe('Banister model', () => {
  it('converges to a steady state under constant load', () => {
    let s = { fitness: 0, fatigue: 0 };
    for (let i = 0; i < 200; i++) s = updateBanister(s, 100);
    expect(s.fitness).toBeCloseTo(100, 3);
    expect(s.fatigue).toBeCloseTo(100, 3);
    expect(formRatio(s.fitness, s.fatigue)).toBeCloseTo(0, 3);
  });
  it('a taper raises form because fatigue decays faster than fitness', () => {
    let s = { fitness: 120, fatigue: 120 };
    s = updateBanister(s, 70);
    s = updateBanister(s, 60);
    const ratio = formRatio(s.fitness, s.fatigue);
    expect(ratio).toBeGreaterThan(0.2);
    expect(formZone(ratio)).toBe('fresh');
  });
  it('a big block pushes form negative', () => {
    let s = { fitness: 100, fatigue: 100 };
    for (let i = 0; i < 3; i++) s = updateBanister(s, 180);
    expect(formZone(formRatio(s.fitness, s.fatigue))).toBe('overreached');
  });
});

describe('ACWR', () => {
  it('is acute over the mean of the previous four weeks', () => {
    const h = [rec(50), rec(100), rec(100), rec(100), rec(100)];
    expect(chronicLoad(h)).toBe(100);
    expect(acwr(130, h)).toBeCloseTo(1.3);
  });
  it('guards against an empty or near-zero chronic load', () => {
    expect(acwr(10, [])).toBeCloseTo(10 / MIN_CHRONIC_LU);
    expect(acwr(500, [rec(0), rec(0)])).toBe(ACWR_CAP);
    expect(acwr(0, [rec(100)])).toBe(0);
  });
  it('classifies zones at the published boundaries', () => {
    expect(acwrZone(0.79)).toBe('low');
    expect(acwrZone(0.8)).toBe('optimal');
    expect(acwrZone(1.3)).toBe('optimal');
    expect(acwrZone(1.45)).toBe('caution');
    expect(acwrZone(1.51)).toBe('danger');
  });
});
