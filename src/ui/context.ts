import { createContext, useContext } from 'react';
import type { GameStore } from '../state/store';

export const StoreContext = createContext<GameStore | null>(null);

export function useStore(): GameStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStore must be used inside StoreContext');
  return store;
}
