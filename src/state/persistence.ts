/** localStorage autosave plus JSON export and import. */
import { deserialize, serialize, type LoadResult } from '../sim/schema';
import type { GameState } from '../sim/types';

export const SAVE_KEY = 'squad-sim:save';

export function loadAutosave(): LoadResult | null {
  let text: string | null;
  try {
    text = localStorage.getItem(SAVE_KEY);
  } catch {
    return null;
  }
  return text === null ? null : deserialize(text);
}

/** Returns an error message if the browser refused the write (e.g. storage full or disabled). */
export function writeAutosave(state: GameState): string | null {
  try {
    localStorage.setItem(SAVE_KEY, serialize(state));
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : 'Could not write to local storage';
  }
}

export function clearAutosave(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    // Storage unavailable: nothing to clear.
  }
}

export function downloadSave(state: GameState): void {
  const blob = new Blob([serialize(state)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${state.squadName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-s${state.season}w${state.week}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function readSaveFile(file: File): Promise<LoadResult> {
  if (file.size > 20 * 1024 * 1024) return { ok: false, error: 'That file is too large to be a save.' };
  return deserialize(await file.text());
}
