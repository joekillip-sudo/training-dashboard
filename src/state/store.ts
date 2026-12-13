/**
 * Minimal external store around the pure game reducer. Simulation runs outside
 * React: a multi-week advance is computed in one reducer call and subscribers
 * are notified once, so the UI renders once per click however many weeks pass.
 */
import { useCallback, useSyncExternalStore } from 'react';
import { gameReducer, type GameAction } from '../sim/actions';
import type { GameState } from '../sim/types';

export interface GameStore {
  getState(): GameState;
  dispatch(action: GameAction): void;
  replace(state: GameState): void;
  subscribe(listener: () => void): () => void;
}

export function createGameStore(initial: GameState, onChange?: (state: GameState) => void): GameStore {
  let state = initial;
  const listeners = new Set<() => void>();
  const set = (next: GameState): void => {
    if (next === state) return;
    state = next;
    onChange?.(state);
    for (const l of listeners) l();
  };
  return {
    getState: () => state,
    dispatch: (action) => set(gameReducer(state, action)),
    replace: set,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/**
 * Subscribes to a slice of state. The selector must return a value that is
 * already in the state (or a primitive), not a newly built object, so React
 * can skip renders when that slice has not changed.
 */
export function useGameSelector<T>(store: GameStore, selector: (s: GameState) => T): T {
  const get = useCallback(() => selector(store.getState()), [store, selector]);
  return useSyncExternalStore(store.subscribe, get, get);
}
