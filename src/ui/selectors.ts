import type { GameState } from '../sim/types';

// Stable selector functions: each returns a slice already held in state, so
// useSyncExternalStore can skip renders when the slice is unchanged.
export const selectAthletes = (s: GameState) => s.athletes;
export const selectRaces = (s: GameState) => s.races;
export const selectInbox = (s: GameState) => s.inbox;
export const selectSeason = (s: GameState) => s.season;
export const selectWeek = (s: GameState) => s.week;
export const selectAbsWeek = (s: GameState) => s.absWeek;
export const selectSquadName = (s: GameState) => s.squadName;
export const selectUnread = (s: GameState) => s.inbox.reduce((n, m) => n + (m.read ? 0 : 1), 0);
