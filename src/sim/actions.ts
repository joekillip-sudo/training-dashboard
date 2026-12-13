/**
 * Every change the player can make, as a pure reducer. The UI store dispatches
 * these, and the tests drive the game through them.
 */
import { advanceWeeks } from './engine';
import { sanitizePlan, type PlannedWeek } from './periodisation';
import type { Athlete, AthleteId, GameState, WeeklyPlan } from './types';

export type GameAction =
  | { type: 'advance'; weeks: number; stopOnEvent: boolean }
  | { type: 'setStandardPlan'; athleteId: AthleteId; plan: WeeklyPlan }
  | { type: 'setWeekPlan'; athleteId: AthleteId; absWeek: number; plan: WeeklyPlan | null }
  | { type: 'applyPlan'; athleteId: AthleteId; weeks: PlannedWeek[] }
  | { type: 'clearOverrides'; athleteId: AthleteId }
  | { type: 'setCrossTrain'; athleteId: AthleteId; value: boolean }
  | { type: 'toggleEntry'; raceId: string; athleteId: AthleteId }
  | { type: 'markRead'; messageId: string }
  | { type: 'markAllRead' };

function updateAthlete(state: GameState, id: AthleteId, fn: (a: Athlete) => Athlete): GameState {
  if (!state.athletes.some((a) => a.id === id)) return state;
  return { ...state, athletes: state.athletes.map((a) => (a.id === id ? fn(a) : a)) };
}

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case 'advance':
      return advanceWeeks(state, action.weeks, action.stopOnEvent);

    case 'setStandardPlan':
      return updateAthlete(state, action.athleteId, (a) => ({
        ...a,
        plan: { ...a.plan, standard: sanitizePlan(action.plan) },
      }));

    case 'setWeekPlan': {
      if (action.absWeek < state.absWeek) return state;
      return updateAthlete(state, action.athleteId, (a) => {
        const overrides = { ...a.plan.overrides };
        if (action.plan === null) delete overrides[action.absWeek];
        else overrides[action.absWeek] = sanitizePlan(action.plan);
        return { ...a, plan: { ...a.plan, overrides } };
      });
    }

    case 'applyPlan':
      return updateAthlete(state, action.athleteId, (a) => {
        const overrides = { ...a.plan.overrides };
        for (const w of action.weeks) {
          if (w.absWeek >= state.absWeek) overrides[w.absWeek] = sanitizePlan(w.plan);
        }
        return { ...a, plan: { ...a.plan, overrides } };
      });

    case 'clearOverrides':
      return updateAthlete(state, action.athleteId, (a) => ({ ...a, plan: { ...a.plan, overrides: {} } }));

    case 'setCrossTrain':
      return updateAthlete(state, action.athleteId, (a) => ({
        ...a,
        plan: { ...a.plan, crossTrainWhenInjured: action.value },
      }));

    case 'toggleEntry': {
      const race = state.races.find((r) => r.id === action.raceId);
      if (!race || race.results !== null || race.season !== state.season || race.week < state.week) return state;
      if (!state.athletes.some((a) => a.id === action.athleteId)) return state;
      const entered = race.entries.includes(action.athleteId);
      const entries = entered ? race.entries.filter((id) => id !== action.athleteId) : [...race.entries, action.athleteId];
      return { ...state, races: state.races.map((r) => (r.id === race.id ? { ...r, entries } : r)) };
    }

    case 'markRead':
      return { ...state, inbox: state.inbox.map((m) => (m.id === action.messageId ? { ...m, read: true } : m)) };

    case 'markAllRead':
      return { ...state, inbox: state.inbox.map((m) => (m.read ? m : { ...m, read: true })) };
  }
}
