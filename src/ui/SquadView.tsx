import { memo, useMemo } from 'react';
import { enteredRaceKm, projectWeek } from '../sim/engine';
import { formRatio } from '../sim/load';
import { EVENT_LABEL, formatTime, predictPerformance } from '../sim/performance';
import { PHASE_INFO, planForWeek } from '../sim/periodisation';
import type { Athlete, RaceEvent } from '../sim/types';
import { AcwrMeter, FormMeter, HealthPill, RiskPill, Stat, Tip } from './common';
import { useStore } from './context';
import { selectAbsWeek, selectAthletes, selectRaces, selectSeason, selectWeek } from './selectors';
import { useGameSelector } from '../state/store';

interface RowProps {
  athlete: Athlete;
  absWeek: number;
  season: number;
  week: number;
  races: readonly RaceEvent[];
  onOpen: (id: string) => void;
}

const SquadRow = memo(function SquadRow({ athlete, absWeek, season, week, races, onOpen }: RowProps) {
  const plan = planForWeek(athlete, absWeek);
  const raceKm = enteredRaceKm(races, season, week, athlete.id);
  const projection = useMemo(() => projectWeek(athlete, plan, absWeek, raceKm), [athlete, plan, absWeek, raceKm]);
  const last = athlete.history.at(-1);
  const predicted = predictPerformance(athlete, athlete.specialty).timeSec;
  const pb = athlete.pbs[athlete.specialty];
  return (
    <tr className="clickable" onClick={() => onOpen(athlete.id)}>
      <td>
        <button type="button" className="athlete-link" onClick={(e) => { e.stopPropagation(); onOpen(athlete.id); }}>
          {athlete.name}
        </button>
        <div className="muted small">
          {athlete.sex === 'M' ? 'Men' : 'Women'} · {athlete.age} · {EVENT_LABEL[athlete.specialty]}
        </div>
      </td>
      <td>
        <HealthPill health={athlete.health} />
      </td>
      <td>
        <FormMeter ratio={formRatio(athlete.fitness, athlete.fatigue)} />
      </td>
      <td>{last ? <AcwrMeter value={last.acwr} /> : <span className="muted">–</span>}</td>
      <td className="num small">
        {PHASE_INFO[plan.phase].label} · {plan.volumeKm} km · {Math.round(plan.qualityShare * 100)}%
        {raceKm > 0 && <div className="muted">+ race</div>}
      </td>
      <td>
        <RiskPill probability={projection.risk.probability} />
      </td>
      <td className="num">
        {formatTime(predicted, athlete.specialty)}
        <div className="muted small">PB {pb ? formatTime(pb, athlete.specialty) : '–'}</div>
      </td>
    </tr>
  );
});

export function SquadView({ onOpenAthlete }: { onOpenAthlete: (id: string) => void }) {
  const store = useStore();
  const athletes = useGameSelector(store, selectAthletes);
  const races = useGameSelector(store, selectRaces);
  const absWeek = useGameSelector(store, selectAbsWeek);
  const season = useGameSelector(store, selectSeason);
  const week = useGameSelector(store, selectWeek);

  const summary = useMemo(() => {
    const available = athletes.filter((a) => a.health.kind === 'fit' || a.health.kind === 'returning').length;
    const out = athletes.length - available;
    const seasonInjuries = athletes.flatMap((a) => a.injuries.filter((i) => i.season === season));
    const weeksLost = seasonInjuries.reduce((s, i) => s + i.weeksOut, 0);
    const spikes = athletes.filter((a) => (a.history.at(-1)?.acwr ?? 0) > 1.5).length;
    return { available, out, injuries: seasonInjuries.length, weeksLost, spikes };
  }, [athletes, season]);

  return (
    <>
      <div className="stats">
        <Stat k="Available" v={`${summary.available} / ${athletes.length}`} tip="Fit or in a return-to-run protocol, so able to race." />
        <Stat k="Out" v={summary.out} tip="Injured or ill: no running this week." />
        <Stat k="Injuries this season" v={summary.injuries} />
        <Stat k="Weeks lost this season" v={summary.weeksLost} tip="Total time-loss weeks from injuries started this season." />
        <Stat k="Load spikes" v={summary.spikes} tip="Athletes whose last week had an acute:chronic workload ratio above 1.5." />
      </div>
      <div className="card">
        <h2>
          Squad
          <Tip>
            Click an athlete to set their training. Form is fitness minus fatigue as a share of fitness. ACWR is last week's load over the
            previous four weeks' average. Risk is the injury probability for next week's planned training.
          </Tip>
        </h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Athlete</th>
                <th>Status</th>
                <th>Form</th>
                <th>ACWR (last wk)</th>
                <th>Plan next wk</th>
                <th>Injury risk</th>
                <th>Predicted / PB</th>
              </tr>
            </thead>
            <tbody>
              {athletes.map((a) => (
                <SquadRow key={a.id} athlete={a} absWeek={absWeek} season={season} week={week} races={races} onOpen={onOpenAthlete} />
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
