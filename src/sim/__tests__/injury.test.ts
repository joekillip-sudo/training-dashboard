import { describe, expect, it } from 'vitest';
import {
  AILMENTS,
  MAX_WEEKLY_PROBABILITY,
  acwrMultiplier,
  assessInjuryRisk,
  chooseInjury,
  illnessProbability,
  returnStages,
  returnVolumeFraction,
  rollSeverity,
  type RiskInput,
} from '../injury';
import { Rng } from '../rng';

const athlete = { age: 25, physiology: { aerobic: 70, threshold: 70, speed: 65, durability: 60 }, injuries: [] };
const base: RiskInput = { athlete, runKm: 80, qualityKm: 12, strengthSessions: 1, acwr: 1.05, formRatio: 0, inReturnProtocol: false, absWeek: 100 };

describe('injury risk', () => {
  it('sits near 1 % a week for a well-managed athlete', () => {
    const p = assessInjuryRisk(base).probability;
    expect(p).toBeGreaterThan(0.005);
    expect(p).toBeLessThan(0.015);
  });
  it('is flat in the ACWR sweet spot and climbs steeply above 1.5', () => {
    expect(acwrMultiplier(0.9)).toBe(1);
    expect(acwrMultiplier(1.3)).toBe(1);
    expect(acwrMultiplier(2)).toBeGreaterThan(acwrMultiplier(1.5) * 2);
  });
  it('rises monotonically with ACWR, volume, intensity and fatigue', () => {
    const p = (over: Partial<RiskInput>) => assessInjuryRisk({ ...base, ...over }).probability;
    const acwrs = [0.9, 1.3, 1.5, 1.8, 2.5].map((a) => p({ acwr: a }));
    const volumes = [60, 100, 140, 200].map((v) => p({ runKm: v, qualityKm: v * 0.15 }));
    const quality = [0.1, 0.2, 0.3, 0.4].map((q) => p({ qualityKm: 80 * q }));
    const fatigue = [0, -0.2, -0.4, -0.8].map((f) => p({ formRatio: f }));
    for (const series of [acwrs, volumes, quality, fatigue]) {
      for (let i = 1; i < series.length; i++) expect(series[i]).toBeGreaterThanOrEqual(series[i - 1] as number);
    }
  });
  it('is reduced by strength work and raised by recent injury and age', () => {
    const p = (over: Partial<RiskInput>) => assessInjuryRisk({ ...base, ...over }).probability;
    expect(p({ strengthSessions: 3 })).toBeLessThan(p({ strengthSessions: 0 }));
    const injured = { ...athlete, injuries: [{ ailmentId: 'calf', startAbsWeek: 90, weeksOut: 3, season: 2 }] };
    const oldInjury = { ...athlete, injuries: [{ ailmentId: 'calf', startAbsWeek: 10, weeksOut: 3, season: 1 }] };
    expect(p({ athlete: injured })).toBeGreaterThan(p({}));
    expect(p({ athlete: oldInjury })).toBeCloseTo(p({}));
    expect(p({ athlete: { ...athlete, age: 38 } })).toBeGreaterThan(p({}));
  });
  it('stays bounded under extreme training loads', () => {
    const r = assessInjuryRisk({
      ...base,
      athlete: { ...athlete, age: 45, physiology: { ...athlete.physiology, durability: 0 } },
      runKm: 1000,
      qualityKm: 1000,
      strengthSessions: 0,
      acwr: 3,
      formRatio: -10,
      inReturnProtocol: true,
    });
    expect(r.probability).toBe(MAX_WEEKLY_PROBABILITY);
    expect(r.factors.every((f) => Number.isFinite(f.multiplier))).toBe(true);
  });
  it('handles a zero-volume week without NaN', () => {
    const r = assessInjuryRisk({ ...base, runKm: 0, qualityKm: 0, acwr: 0 });
    expect(Number.isFinite(r.probability)).toBe(true);
  });
});

describe('injury selection', () => {
  it('volume-driven risk produces more bone stress injuries than intensity-driven risk', () => {
    const count = (input: RiskInput) => {
      const rng = new Rng(7);
      const risk = assessInjuryRisk(input);
      let bone = 0;
      for (let i = 0; i < 2000; i++) if (chooseInjury(rng, risk, []).category === 'bone') bone++;
      return bone;
    };
    const volume = count({ ...base, runKm: 180, qualityKm: 15, athlete: { ...athlete, physiology: { ...athlete.physiology, durability: 30 } } });
    const intensity = count({ ...base, runKm: 70, qualityKm: 28, acwr: 1.7 });
    expect(volume).toBeGreaterThan(intensity * 1.5);
  });
  it('never picks an illness as an injury, and severities stay in range', () => {
    const rng = new Rng(3);
    const risk = assessInjuryRisk(base);
    for (let i = 0; i < 500; i++) {
      const a = chooseInjury(rng, risk, []);
      expect(a.category).not.toBe('illness');
      const w = rollSeverity(rng, a, rng.range(0, 100));
      expect(w).toBeGreaterThanOrEqual(a.minWeeks);
      expect(w).toBeLessThanOrEqual(a.maxWeeks);
    }
  });
  it('has a valid catalogue', () => {
    const ids = new Set(AILMENTS.map((a) => a.id));
    expect(ids.size).toBe(AILMENTS.length);
    for (const a of AILMENTS) expect(a.minWeeks).toBeLessThanOrEqual(a.maxWeeks);
  });
});

describe('return to run and illness', () => {
  it('ramps volume up through the protocol to 90 %', () => {
    for (const weeks of [1, 4, 8, 12, 40]) {
      const stages = returnStages(weeks);
      expect(stages).toBeGreaterThanOrEqual(1);
      expect(stages).toBeLessThanOrEqual(5);
      let prev = 0;
      for (let s = 1; s <= stages; s++) {
        const f = returnVolumeFraction(s, stages);
        expect(f).toBeGreaterThan(prev);
        prev = f;
      }
      expect(prev).toBeCloseTo(0.9);
    }
  });
  it('makes illness more likely when deeply fatigued or overreached', () => {
    expect(illnessProbability(-0.5, 0)).toBeGreaterThan(illnessProbability(0, 0));
    expect(illnessProbability(-0.5, 4)).toBeCloseTo(illnessProbability(-0.5, 0) * 2);
  });
});
