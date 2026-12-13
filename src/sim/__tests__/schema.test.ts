import { describe, expect, it } from 'vitest';
import { advanceWeeks } from '../engine';
import { deserialize, serialize } from '../schema';
import { game } from './helpers';

describe('save and load', () => {
  it('round-trips a game mid-career and continues identically', () => {
    const s = advanceWeeks(game(77), 60, false);
    const loaded = deserialize(serialize(s));
    if (!loaded.ok) throw new Error(loaded.error);
    expect(loaded.state).toEqual(s);
    expect(advanceWeeks(loaded.state, 10, false)).toEqual(advanceWeeks(s, 10, false));
  });
  it('rejects invalid JSON', () => {
    expect(deserialize('{not json').ok).toBe(false);
  });
  it('rejects a different schema version', () => {
    const r = deserialize(JSON.stringify({ ...game(), schemaVersion: 99 }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/version 99/);
  });
  it('rejects tampered fields with a path to the problem', () => {
    const s = JSON.parse(serialize(game())) as { athletes: { physiology: { aerobic: unknown } }[] };
    const first = s.athletes[0];
    if (!first) throw new Error('no athlete');
    first.physiology.aerobic = 'fast';
    const r = deserialize(JSON.stringify(s));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe('athletes[0].physiology.aerobic should be a number');
  });
  it('rejects race entries for athletes who do not exist', () => {
    const s = game();
    const bad = { ...s, races: s.races.map((r, i) => (i === 0 ? { ...r, entries: ['ghost'] } : r)) };
    expect(deserialize(JSON.stringify(bad)).ok).toBe(false);
  });
});
