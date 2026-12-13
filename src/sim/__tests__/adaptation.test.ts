import { describe, expect, it } from 'vitest';
import { adaptWeek, ageOneYear, maintenanceKm, type AdaptationInput } from '../adaptation';
import { baseVdot } from '../performance';
import type { Physiology, Potential } from '../types';

const phys: Physiology = { aerobic: 70, threshold: 65, speed: 60, durability: 60 };
const pot: Potential = { aerobic: 85, threshold: 85, speed: 80 };
const steady: AdaptationInput = {
  runKm: maintenanceKm(70),
  qualityKm: (65 - 25) / 4.5,
  crossLoad: 0,
  strengthSessions: 1,
  age: 26,
  acwr: 1,
  formRatio: 0,
  overreachWeeks: 0,
  injured: false,
};

function run(weeks: number, input: AdaptationInput, start = phys, potential = pot): Physiology {
  let p = start;
  for (let i = 0; i < weeks; i++) p = adaptWeek(p, potential, input);
  return p;
}

describe('adaptation', () => {
  it('holds aerobic and threshold steady at maintenance training', () => {
    const p = run(20, steady);
    expect(p.aerobic).toBeCloseTo(70, 5);
    expect(p.threshold).toBeCloseTo(65, 5);
  });
  it('more volume raises aerobic capacity, but never past the ceiling', () => {
    const p = run(30, { ...steady, runKm: 140 });
    expect(p.aerobic).toBeGreaterThan(75);
    const forever = run(500, { ...steady, runKm: 250, qualityKm: 60 });
    expect(forever.aerobic).toBeLessThanOrEqual(pot.aerobic);
    expect(forever.threshold).toBeLessThanOrEqual(pot.threshold);
  });
  it('four weeks of complete rest costs roughly 3–8 % of VDOT', () => {
    const p = run(4, { ...steady, runKm: 0, qualityKm: 0, strengthSessions: 0, injured: true });
    const loss = 1 - baseVdot(p.aerobic, 'M') / baseVdot(phys.aerobic, 'M');
    expect(loss).toBeGreaterThan(0.03);
    expect(loss).toBeLessThan(0.08);
    expect(p.durability).toBeLessThan(phys.durability);
  });
  it('cross-training limits detraining', () => {
    const rest = run(4, { ...steady, runKm: 0, qualityKm: 0, injured: true });
    const cross = run(4, { ...steady, runKm: 0, qualityKm: 0, crossLoad: 60, injured: true });
    expect(cross.aerobic).toBeGreaterThan(rest.aerobic);
  });
  it('overreaching blunts gains', () => {
    const fresh = run(10, { ...steady, runKm: 140 });
    const overreached = run(10, { ...steady, runKm: 140, formRatio: -0.5, overreachWeeks: 4 });
    expect(overreached.aerobic).toBeLessThan(fresh.aerobic);
  });
  it('keeps every quality within 1–100 for boundary inputs', () => {
    const extremes: Physiology[] = [
      { aerobic: 1, threshold: 1, speed: 1, durability: 1 },
      { aerobic: 100, threshold: 100, speed: 100, durability: 100 },
    ];
    for (const start of extremes) {
      for (const input of [steady, { ...steady, runKm: 1e6, qualityKm: 1e6, crossLoad: 1e6, strengthSessions: 99, acwr: 3 }, { ...steady, runKm: 0, qualityKm: 0, injured: true }]) {
        const p = run(52, input, start, { aerobic: 100, threshold: 100, speed: 100 });
        for (const v of Object.values(p)) {
          expect(v).toBeGreaterThanOrEqual(1);
          expect(v).toBeLessThanOrEqual(100);
        }
      }
    }
  });
});

describe('ageing', () => {
  it('leaves athletes under 31 untouched and declines older athletes', () => {
    expect(ageOneYear(phys, pot, 30).phys).toEqual(phys);
    const aged = ageOneYear(phys, pot, 36);
    expect(aged.phys.aerobic).toBeLessThan(phys.aerobic);
    expect(aged.potential.speed).toBeLessThan(pot.speed);
    expect(phys.speed - aged.phys.speed).toBeGreaterThan(phys.aerobic - aged.phys.aerobic);
  });
});
