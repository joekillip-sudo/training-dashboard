import { useState } from 'react';
import type { InboxCategory } from '../sim/types';
import { useGameSelector } from '../state/store';
import { Pill, type Tone } from './common';
import { useStore } from './context';
import { selectInbox } from './selectors';

const CATEGORY: Record<InboxCategory, { label: string; tone: Tone }> = {
  injury: { label: 'Injury', tone: 'critical' },
  illness: { label: 'Illness', tone: 'serious' },
  warning: { label: 'Warning', tone: 'warning' },
  return: { label: 'Return', tone: 'good' },
  race: { label: 'Race', tone: 'info' },
  season: { label: 'Season', tone: 'info' },
  info: { label: 'Info', tone: 'info' },
};

export function InboxView({ onOpenAthlete }: { onOpenAthlete: (id: string) => void }) {
  const store = useStore();
  const inbox = useGameSelector(store, selectInbox);
  const [filter, setFilter] = useState<InboxCategory | 'all'>('all');
  const shown = filter === 'all' ? inbox : inbox.filter((m) => m.category === filter);

  return (
    <div className="card">
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
        <h2 style={{ marginBottom: 0 }}>Inbox</h2>
        <div className="row">
          <select className="btn small" aria-label="Filter messages" value={filter} onChange={(e) => setFilter(e.target.value as InboxCategory | 'all')}>
            <option value="all">All messages</option>
            {(Object.keys(CATEGORY) as InboxCategory[]).map((c) => (
              <option key={c} value={c}>
                {CATEGORY[c].label}
              </option>
            ))}
          </select>
          <button type="button" className="btn small" onClick={() => store.dispatch({ type: 'markAllRead' })}>
            Mark all read
          </button>
        </div>
      </div>
      {shown.length === 0 && <p className="muted small">No messages.</p>}
      {shown.map((m) => (
        <div key={m.id} className={`msg${m.read ? '' : ' unread'}`} onClick={() => !m.read && store.dispatch({ type: 'markRead', messageId: m.id })}>
          <Pill tone={CATEGORY[m.category].tone}>{CATEGORY[m.category].label}</Pill>
          <div>
            <div className="title">{m.title}</div>
            <div className="body">{m.body}</div>
            {m.athleteId && (
              <button type="button" className="athlete-link small" onClick={() => onOpenAthlete(m.athleteId ?? '')}>
                Open athlete
              </button>
            )}
          </div>
          <div className="meta">
            S{m.season} W{m.week}
          </div>
        </div>
      ))}
    </div>
  );
}
