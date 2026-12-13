import { newGame } from '../squad';
import type { Athlete, GameState, WeeklyPlan } from '../types';

export function game(seed = 1234): GameState {
  return newGame({ seed, squadName: 'Test Harriers' });
}

export function firstAthlete(state: GameState): Athlete {
  const a = state.athletes[0];
  if (!a) throw new Error('no athletes');
  return a;
}

/** Sets every athlete's standard plan. */
export function withPlan(state: GameState, plan: WeeklyPlan): GameState {
  return { ...state, athletes: state.athletes.map((a) => ({ ...a, plan: { ...a.plan, standard: plan, overrides: {} } })) };
}
