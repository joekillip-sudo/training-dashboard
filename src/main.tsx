import { StrictMode, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { newGame } from './sim/squad';
import type { GameState } from './sim/types';
import { loadAutosave, writeAutosave } from './state/persistence';
import { createGameStore } from './state/store';
import { App } from './ui/App';
import { StoreContext } from './ui/context';
import './styles.css';

const saved = loadAutosave();
let startupMessage: string | null = null;
let initial: GameState;
if (saved?.ok) {
  initial = saved.state;
} else {
  if (saved && !saved.ok) startupMessage = `Your autosave could not be loaded (${saved.error}), so a new game was started.`;
  initial = newGame({ seed: Math.floor(Math.random() * 2 ** 32), squadName: 'Riverside Harriers' });
}

// Autosave after every change; surface a failure (e.g. storage disabled) in the UI.
let saveError: string | null = writeAutosave(initial);
const saveListeners = new Set<() => void>();
const store = createGameStore(initial, (state) => {
  const err = writeAutosave(state);
  if (err !== saveError) {
    saveError = err;
    saveListeners.forEach((l) => l());
  }
});

function Root() {
  const err = useSyncExternalStore(
    (l) => {
      saveListeners.add(l);
      return () => saveListeners.delete(l);
    },
    () => saveError,
  );
  return <App startupMessage={startupMessage} saveError={err} />;
}

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Missing #root element');
createRoot(rootEl).render(
  <StrictMode>
    <StoreContext.Provider value={store}>
      <Root />
    </StoreContext.Provider>
  </StrictMode>,
);
