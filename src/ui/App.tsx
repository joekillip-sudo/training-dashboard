import { useRef, useState } from 'react';
import { monthOfWeek, seasonPart } from '../sim/calendar';
import { upcomingRaces } from '../sim/engine';
import { seedFromString } from '../sim/rng';
import { newGame } from '../sim/squad';
import type { GameState } from '../sim/types';
import { downloadSave, readSaveFile } from '../state/persistence';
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
  const fileInput = useRef<HTMLInputElement>(null);

  const openAthlete = (id: string): void => {
    setAthleteId(id);
    setTab('athlete');
  };
  const next = upcomingRaces({ races, season, week }).find((r) => r.entries.length > 0);
  const weeksToNext = next ? next.week - week + 1 : 4;

  const importSave = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    const result = await readSaveFile(file);
    if (result.ok) {
      store.replace(result.state);
      setAthleteId(null);
      setTab('squad');
      setNotice(`Loaded ${result.state.squadName}, season ${result.state.season} week ${result.state.week}.`);
    } else {
      setNotice(`Could not load that file: ${result.error}`);
    }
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
          <button type="button" className="btn" onClick={() => downloadSave(store.getState())}>
            Export save
          </button>
          <button type="button" className="btn" onClick={() => fileInput.current?.click()}>
            Import
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              void importSave(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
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
