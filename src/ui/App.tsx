import { useState } from 'react';
import { monthOfWeek, seasonPart } from '../sim/calendar';
import { upcomingRaces } from '../sim/engine';
import { seedFromString } from '../sim/rng';
import { newGame } from '../sim/squad';
import type { GameState } from '../sim/types';
import { readSaveFile } from '../state/persistence';
import { deserialize, serialize } from '../sim/schema';
import { useGameSelector } from '../state/store';
import { AthleteView } from './AthleteView';
import { CalendarView } from './CalendarView';
import { useStore } from './context';
import { InboxView } from './InboxView';
import { selectRaces, selectSeason, selectSquadName, selectUnread, selectWeek } from './selectors';
import { SquadView } from './SquadView';

type Tab = 'squad' | 'athlete' | 'calendar' | 'inbox';

export function App({ startupMessage, saveError }: { startupMessage: string | null; saveError: string | null }) {
  const store = useStore();
  const squadName = useGameSelector(store, selectSquadName);
  const season = useGameSelector(store, selectSeason);
  const week = useGameSelector(store, selectWeek);
  const races = useGameSelector(store, selectRaces);
  const unread = useGameSelector(store, selectUnread);
  const [tab, setTab] = useState<Tab>('squad');
  const [athleteId, setAthleteId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(startupMessage);
  const [showNewGame, setShowNewGame] = useState(false);
  const [showSaves, setShowSaves] = useState(false);

  const openAthlete = (id: string): void => {
    setAthleteId(id);
    setTab('athlete');
  };
  const next = upcomingRaces({ races, season, week }).find((r) => r.entries.length > 0);
  const weeksToNext = next ? next.week - week + 1 : 4;

  const loaded = (state: GameState): void => {
    store.replace(state);
    setAthleteId(null);
    setTab('squad');
    setShowSaves(false);
    setNotice(`Loaded ${state.squadName}, season ${state.season} week ${state.week}.`);
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <h1>{squadName}</h1>
          <div className="sub">
            Season {season} · Week {week} ({monthOfWeek(week)}) · {seasonPart(week)}
          </div>
        </div>
        <div className="spacer" />
        <div className="advance">
          <button type="button" className="btn primary" onClick={() => store.dispatch({ type: 'advance', weeks: 1, stopOnEvent: false })}>
            Next week
          </button>
          <button
            type="button"
            className="btn"
            title="Simulates week by week, stopping early after any race, injury or illness"
            onClick={() => store.dispatch({ type: 'advance', weeks: weeksToNext, stopOnEvent: true })}
          >
            {next ? `To ${next.name.split(':')[0]} (${weeksToNext} wk)` : 'Advance 4 weeks'}
          </button>
          <button type="button" className="btn" onClick={() => setShowSaves(true)}>
            Save / load
          </button>
          <button type="button" className="btn danger" onClick={() => setShowNewGame(true)}>
            New game
          </button>
        </div>
      </header>

      {saveError && <div className="banner error">Autosave failed: {saveError}. Export your save to keep progress.</div>}
      {notice && (
        <div className="banner row" style={{ justifyContent: 'space-between' }}>
          <span>{notice}</span>
          <button type="button" className="btn small" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      <nav className="tabs" role="tablist">
        {(
          [
            ['squad', 'Squad'],
            ['athlete', 'Athlete'],
            ['calendar', 'Calendar'],
            ['inbox', 'Inbox'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            className="tab"
            aria-selected={tab === key}
            disabled={key === 'athlete' && athleteId === null}
            onClick={() => setTab(key)}
          >
            {label}
            {key === 'inbox' && unread > 0 && <span className="count">{unread}</span>}
          </button>
        ))}
      </nav>

      <main>
        {tab === 'squad' && <SquadView onOpenAthlete={openAthlete} />}
        {tab === 'athlete' && athleteId !== null && <AthleteView athleteId={athleteId} onBack={() => setTab('squad')} />}
        {tab === 'calendar' && <CalendarView onOpenAthlete={openAthlete} />}
        {tab === 'inbox' && <InboxView onOpenAthlete={openAthlete} />}
      </main>

      {showSaves && <SaveDialog state={store.getState()} onClose={() => setShowSaves(false)} onLoad={loaded} />}

      {showNewGame && (
        <NewGameDialog
          onCancel={() => setShowNewGame(false)}
          onCreate={(state) => {
            store.replace(state);
            setShowNewGame(false);
            setAthleteId(null);
            setTab('squad');
            setNotice(`New squad created with seed "${state.seed}".`);
          }}
        />
      )}
    </div>
  );
}

function NewGameDialog({ onCancel, onCreate }: { onCancel: () => void; onCreate: (s: GameState) => void }) {
  const [name, setName] = useState('Riverside Harriers');
  const [seed, setSeed] = useState(() => String(Math.floor(Math.random() * 1e9)));
  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-labelledby="ng-title" onClick={onCancel}>
      <form
        className="modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          const numeric = /^\d+$/.test(seed.trim()) ? Number(seed.trim()) >>> 0 : seedFromString(seed);
          onCreate(newGame({ seed: numeric, squadName: name }));
        }}
      >
        <h3 id="ng-title">New game</h3>
        <p className="small muted" style={{ marginBottom: 12 }}>
          This replaces the current autosave. Export first if you want to keep it.
        </p>
        <div className="field">
          <label htmlFor="ng-name">Squad name</label>
          <input id="ng-name" type="text" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ng-seed">
            Seed <span className="muted">same seed, same squad</span>
          </label>
          <input id="ng-seed" type="text" value={seed} onChange={(e) => setSeed(e.target.value)} />
        </div>
        <div className="row">
          <button type="submit" className="btn primary">
            Start
          </button>
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

/**
 * Saves as copyable text: the game also runs inside pages that block file
 * downloads, so a save is moved by copying and pasting (or loading a .json file).
 */
function SaveDialog({ state, onClose, onLoad }: { state: GameState; onClose: () => void; onLoad: (s: GameState) => void }) {
  const text = serialize(state);
  const [copied, setCopied] = useState<string | null>(null);
  const [pasted, setPasted] = useState('');
  const [error, setError] = useState<string | null>(null);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied('Copied. Paste it into a note or document to keep it.');
    } catch {
      setCopied('Your browser blocked copying. Click in the box, select all, and copy it by hand.');
    }
  };
  const load = (raw: string): void => {
    const r = deserialize(raw.trim());
    if (r.ok) onLoad(r.state);
    else setError(`That save could not be loaded: ${r.error}`);
  };

  return (
    <div className="modal-back" role="dialog" aria-modal="true" aria-labelledby="sv-title" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3 id="sv-title">Save / load</h3>
        <p className="small muted" style={{ marginBottom: 10 }}>
          The game saves itself in this browser after every change. To keep a backup or move to another device, copy your save and keep the
          text somewhere safe.
        </p>
        <div className="field">
          <label htmlFor="sv-out">Your save</label>
          <textarea id="sv-out" readOnly rows={3} value={text} onFocus={(e) => e.currentTarget.select()} />
        </div>
        <div className="row" style={{ marginBottom: 6 }}>
          <button type="button" className="btn primary" onClick={() => void copy()}>
            Copy save
          </button>
        </div>
        {copied && <p className="small soft" style={{ marginBottom: 10 }}>{copied}</p>}
        <div className="field" style={{ marginTop: 10 }}>
          <label htmlFor="sv-in">Load a save: paste it here</label>
          <textarea id="sv-in" rows={3} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Paste a save" />
        </div>
        {error && <div className="banner error small">{error}</div>}
        <div className="row">
          <button type="button" className="btn" disabled={pasted.trim() === ''} onClick={() => load(pasted)}>
            Load pasted save
          </button>
          <label className="btn">
            Load from file
            <input
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void readSaveFile(f).then((r) => (r.ok ? onLoad(r.state) : setError(`That file could not be loaded: ${r.error}`)));
              }}
            />
          </label>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
