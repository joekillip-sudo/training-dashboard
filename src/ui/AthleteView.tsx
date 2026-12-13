import { useMemo, useState } from 'react';
import { aerobicTarget, speedTarget, thresholdTarget } from '../sim/adaptation';
import { fromAbsWeek, toAbsWeek } from '../sim/calendar';
import { enteredRaceKm, projectWeek, upcomingRaces } from '../sim/engine';
import { getAilment, tissueCapacityKm } from '../sim/injury';
import { chronicRunKm, clamp, formRatio } from '../sim/load';
import { EVENT_LABEL, formatTime, predictPerformance } from '../sim/performance';
import {
  MAX_QUALITY_SHARE,
  MAX_STRENGTH,
  PHASE_INFO,
  buildMacrocycle,
  planForWeek,
  suggestedPeakKm,
} from '../sim/periodisation';
import type { Athlete, WeeklyPlan } from '../sim/types';
import { EVENT_CODES, PHASES } from '../sim/types';
import { useGameSelector } from '../state/store';
import { AcwrMeter, AttributeBar, FormMeter, HealthPill, Pill, RiskPill, Stat, Tip, riskTone } from './common';
import { useStore } from './context';
import { selectAbsWeek, selectAthletes, selectRaces, selectSeason, selectWeek } from './selectors';
import { TimeChart } from './TimeChart';

const STATUS_COLOR = {
  fit: 'var(--series-1)',
  returning: 'var(--warning)',
  injured: 'var(--critical)',
  ill: 'var(--serious)',
} as const;

function weekLabel(absWeek: number): string {
  const { season, week } = fromAbsWeek(absWeek);
  return `S${season} W${week}`;
}

export function AthleteView({ athleteId, onBack }: { athleteId: string; onBack: () => void }) {
  const store = useStore();
  const athletes = useGameSelector(store, selectAthletes);
  const absWeek = useGameSelector(store, selectAbsWeek);
  const athlete = athletes.find((a) => a.id === athleteId);

  if (!athlete) {
    return (
      <div className="card">
        <p>That athlete is no longer in the squad.</p>
        <button type="button" className="btn" onClick={onBack}>
          Back to squad
        </button>
      </div>
    );
  }

  return (
    <div className="grid">
      <div className="row">
        <button type="button" className="btn small" onClick={onBack}>
          ← Squad
        </button>
      </div>
      <Overview athlete={athlete} />
      <div className="grid two">
        {/* Keyed so the draft resets when the week or athlete changes. */}
        <PlanEditor key={`${athlete.id}-${absWeek}`} athlete={athlete} />
        <PlanBuilder key={`b-${athlete.id}`} athlete={athlete} />
      </div>
      <Charts athlete={athlete} />
      <div className="grid two">
        <Predictions athlete={athlete} />
        <InjuryHistory athlete={athlete} />
      </div>
    </div>
  );
}

function Overview({ athlete }: { athlete: Athlete }) {
  const store = useStore();
  const absWeek = useGameSelector(store, selectAbsWeek);
  const plan = planForWeek(athlete, absWeek);
  const p = athlete.physiology;
  const last = athlete.history.at(-1);
  const supports = {
    aerobic: aerobicTarget(plan.volumeKm),
    threshold: thresholdTarget(plan.volumeKm * plan.qualityShare),
    speed: speedTarget(plan.qualityShare, plan.strengthSessions),
  };
  const arrow = (target: number, current: number, ceiling: number): string => {
    const t = Math.min(target, ceiling);
    if (t > current + 0.5) return '↑';
    if (t < current - 0.5) return '↓';
    return '→';
  };

  return (
    <div className="card">
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
        <div>
          <h2 style={{ fontSize: 20, color: 'var(--text)', textTransform: 'none', letterSpacing: 0, marginBottom: 2 }}>{athlete.name}</h2>
          <div className="muted small">
            {athlete.sex === 'M' ? 'Men' : 'Women'} · age {athlete.age} · specialty {EVENT_LABEL[athlete.specialty]}
          </div>
        </div>
        <HealthPill health={athlete.health} />
      </div>
      <div className="grid two">
        <div>
          <div className="field">
            <label>
              Form
              <Tip>
                Fitness minus fatigue as a share of fitness (Banister model: fitness averages load over 42 days, fatigue over 7). Below −30 %
                is overreached: gains are blunted and illness risk climbs. +30 % to +45 % is the taper sweet spot, worth up to 3 % on race day.
              </Tip>
            </label>
            <FormMeter ratio={formRatio(athlete.fitness, athlete.fatigue)} />
          </div>
          <div className="field">
            <label>
              ACWR, last week
              <Tip>
                Acute:chronic workload ratio: last week's load over the average of the four weeks before. 0.8–1.3 is the sweet spot. Above 1.5,
                injury risk climbs steeply because the tissues have not adapted to the new load.
              </Tip>
            </label>
            {last ? <AcwrMeter value={last.acwr} /> : <span className="muted">No history</span>}
          </div>
          <div className="stats">
            <Stat k="Fitness" v={Math.round(athlete.fitness)} tip="Chronic training load in load units (LU): an easy km is 1 LU, a quality km 2.2 LU, a strength session 12 LU." />
            <Stat k="Fatigue" v={Math.round(athlete.fatigue)} tip="Acute training load (7-day time constant) in load units." />
            <Stat k="4-wk avg km" v={Math.round(chronicRunKm(athlete.history))} />
            <Stat k="Capacity" v={`${Math.round(tissueCapacityKm(p.durability))} km`} tip="Weekly running the athlete's bones and tendons tolerate, from durability. Injury risk rises above 85 % of it." />
          </div>
        </div>
        <div>
          <AttributeBar label="Aerobic" value={p.aerobic} potential={athlete.potential.aerobic} tip="Aerobic capacity (VO2max and economy). Sets VDOT: 35 + half the rating, 10 % lower for women. Built by volume." />
          <AttributeBar label="Threshold" value={p.threshold} potential={athlete.potential.threshold} tip="How long the athlete holds a high fraction of VO2max. Built by quality km (threshold and faster). Matters most at 10,000 m and XC." />
          <AttributeBar label="Speed" value={p.speed} potential={athlete.potential.speed} tip="Anaerobic and neuromuscular speed. Built by a high share of fast running and by strength work. Matters most at 1500 m." />
          <AttributeBar label="Durability" value={p.durability} tip="Musculoskeletal robustness. Rises slowly with consistent training in the ACWR sweet spot and with strength work, and falls when not running or after load spikes." />
          <p className="small muted" style={{ marginTop: 8 }}>
            This week's plan supports aerobic {Math.round(clamp(supports.aerobic, 0, 100))} {arrow(supports.aerobic, p.aerobic, athlete.potential.aerobic)}, threshold{' '}
            {Math.round(clamp(supports.threshold, 0, 100))} {arrow(supports.threshold, p.threshold, athlete.potential.threshold)}, speed {Math.round(clamp(supports.speed, 0, 100))}{' '}
            {arrow(supports.speed, p.speed, athlete.potential.speed)}.{' '}
            <Tip>
              Each quality drifts a few percent a week towards the level the training supports, capped at the athlete's ceiling (the tick mark).
              Gains are faster for younger athletes and blunted when overreached.
            </Tip>
          </p>
        </div>
      </div>
    </div>
  );
}

function PlanEditor({ athlete }: { athlete: Athlete }) {
  const store = useStore();
  const absWeek = useGameSelector(store, selectAbsWeek);
  const season = useGameSelector(store, selectSeason);
  const week = useGameSelector(store, selectWeek);
  const races = useGameSelector(store, selectRaces);
  const current = planForWeek(athlete, absWeek);
  const hasOverride = athlete.plan.overrides[absWeek] !== undefined;
  const [draft, setDraft] = useState<WeeklyPlan>(current);
  const raceKm = enteredRaceKm(races, season, week, athlete.id);
  const projection = useMemo(() => projectWeek(athlete, draft, absWeek, raceKm), [athlete, draft, absWeek, raceKm]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(current);
  const set = (patch: Partial<WeeklyPlan>): void => setDraft((d) => ({ ...d, ...patch }));

  return (
    <div className="card">
      <h2>
        Plan for this week (S{season} W{week})
        <Tip>
          Adjust volume, intensity and strength work; the projection and injury risk update as you move the sliders. "This week only" overrides
          one week; "Every week" changes the standard week used whenever no specific plan is set.
        </Tip>
      </h2>
      {projection.training.constraint && <div className="banner">{projection.training.constraint}</div>}
      <div className="field">
        <label htmlFor="phase">Phase</label>
        <select id="phase" value={draft.phase} onChange={(e) => set({ phase: e.target.value as WeeklyPlan['phase'] })}>
          {PHASES.map((p) => (
            <option key={p} value={p}>
              {PHASE_INFO[p].label}: {PHASE_INFO[p].description}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="vol">
          Volume <span className="num">{draft.volumeKm} km</span>
        </label>
        <input id="vol" type="range" min={0} max={200} step={1} value={draft.volumeKm} onChange={(e) => set({ volumeKm: Number(e.target.value) })} />
      </div>
      <div className="field">
        <label htmlFor="q">
          Quality share (threshold and faster) <span className="num">{Math.round(draft.qualityShare * 100)}% · {Math.round(draft.volumeKm * draft.qualityShare)} km</span>
        </label>
        <input id="q" type="range" min={0} max={MAX_QUALITY_SHARE} step={0.01} value={draft.qualityShare} onChange={(e) => set({ qualityShare: Number(e.target.value) })} />
      </div>
      <div className="field">
        <label htmlFor="s">
          Strength & conditioning <span className="num">{draft.strengthSessions} / wk</span>
        </label>
        <input id="s" type="range" min={0} max={MAX_STRENGTH} step={1} value={draft.strengthSessions} onChange={(e) => set({ strengthSessions: Number(e.target.value) })} />
      </div>
      <label className="check" style={{ marginBottom: 12 }}>
        <input
          type="checkbox"
          checked={athlete.plan.crossTrainWhenInjured}
          onChange={(e) => store.dispatch({ type: 'setCrossTrain', athleteId: athlete.id, value: e.target.checked })}
        />
        Cross-train when injured (pool running and cycling keep about half the load without impact)
      </label>

      <div className="stats">
        <Stat k="Load" v={`${Math.round(projection.load)} LU`} tip={raceKm > 0 ? `Includes ${raceKm} km of racing, warm-up and cool-down.` : 'Weighted load for the week.'} />
        <Stat k="Injury risk" v={<RiskPill probability={projection.risk.probability} />} tip="Probability of a new time-loss injury this week." />
        <Stat k="Illness risk" v={`${(projection.illnessProbability * 100).toFixed(1)}%`} tip="Heavy fatigue suppresses immune function." />
      </div>
      <div className="field">
        <label>Projected ACWR</label>
        <AcwrMeter value={projection.acwr} />
      </div>
      <div className="field">
        <label>Projected form after the week</label>
        <FormMeter ratio={projection.formRatio} />
      </div>

      <RiskBreakdown factors={projection.risk.factors} />

      <div className="row" style={{ marginTop: 12 }}>
        <button type="button" className="btn primary" disabled={!dirty} onClick={() => store.dispatch({ type: 'setWeekPlan', athleteId: athlete.id, absWeek, plan: draft })}>
          This week only
        </button>
        <button type="button" className="btn" onClick={() => store.dispatch({ type: 'setStandardPlan', athleteId: athlete.id, plan: draft })}>
          Every week
        </button>
        <button type="button" className="btn" disabled={!dirty} onClick={() => setDraft(current)}>
          Reset
        </button>
        {hasOverride && (
          <button type="button" className="btn small" onClick={() => store.dispatch({ type: 'setWeekPlan', athleteId: athlete.id, absWeek, plan: null })}>
            Use standard week
          </button>
        )}
      </div>
    </div>
  );
}

function RiskBreakdown({ factors }: { factors: ReturnType<typeof projectWeek>['risk']['factors'] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>
              Risk factor{' '}
              <Tip>
                Weekly injury probability = 1 − e^(−1.1 % × product of multipliers). A well-managed athlete sits near 1 % a week, about a 40 % chance
                of at least one injury a season.
              </Tip>
            </th>
            <th style={{ textAlign: 'right' }}>Multiplier</th>
          </tr>
        </thead>
        <tbody>
          {factors.map((f) => {
            const tone = f.multiplier > 1.5 ? 'critical' : f.multiplier > 1.1 ? 'warning' : f.multiplier < 0.99 ? 'good' : 'info';
            return (
              <tr key={f.key}>
                <td className="small">
                  {f.label} <Tip>{f.detail}</Tip>
                </td>
                <td className="num small" style={{ textAlign: 'right' }}>
                  <Pill tone={tone}>×{f.multiplier.toFixed(2)}</Pill>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const PHASE_COLOR: Record<WeeklyPlan['phase'], string> = {
  base: '#2d5d8f',
  build: 'var(--series-1)',
  peak: '#7cb7f5',
  taper: 'var(--series-3)',
  race: 'var(--warning)',
  recovery: 'var(--axis)',
};

function PlanStrip({ weeks, title }: { weeks: { absWeek: number; plan: WeeklyPlan }[]; title: string }) {
  const max = Math.max(1, ...weeks.map((w) => w.plan.volumeKm));
  return (
    <>
      <div className="plan-strip" role="img" aria-label={title}>
        {weeks.map((w) => (
          <div
            key={w.absWeek}
            className={`wk phase-${w.plan.phase}`}
            style={{ height: `${Math.max(4, (w.plan.volumeKm / max) * 100)}%` }}
            title={`${weekLabel(w.absWeek)} · ${PHASE_INFO[w.plan.phase].label} · ${w.plan.volumeKm} km · ${Math.round(w.plan.qualityShare * 100)}% quality · ${w.plan.strengthSessions} S&C`}
          />
        ))}
      </div>
      <div className="row small muted" style={{ justifyContent: 'space-between' }}>
        <span>{weeks[0] ? weekLabel(weeks[0].absWeek) : ''}</span>
        <span>{weeks.at(-1) ? weekLabel(weeks.at(-1)?.absWeek ?? 0) : ''}</span>
      </div>
    </>
  );
}

function PhaseLegend() {
  return (
    <div className="phase-legend">
      {PHASES.map((p) => (
        <span key={p} style={{ ['--c' as string]: PHASE_COLOR[p] }}>
          {PHASE_INFO[p].label}
        </span>
      ))}
    </div>
  );
}

function PlanBuilder({ athlete }: { athlete: Athlete }) {
  const store = useStore();
  const absWeek = useGameSelector(store, selectAbsWeek);
  const races = useGameSelector(store, selectRaces);
  const season = useGameSelector(store, selectSeason);
  const week = useGameSelector(store, selectWeek);
  const upcoming = useMemo(() => upcomingRaces({ races, season, week }), [races, season, week]);
  const defaultRace = upcoming.find((r) => r.event === athlete.specialty && r.week - week >= 6) ?? upcoming.find((r) => r.event === athlete.specialty) ?? upcoming[0];
  const [raceId, setRaceId] = useState<string>(defaultRace?.id ?? '');
  const [peakKm, setPeakKm] = useState<number>(suggestedPeakKm(athlete));
  const [strength, setStrength] = useState<number>(Math.max(1, athlete.plan.standard.strengthSessions));
  const race = upcoming.find((r) => r.id === raceId) ?? defaultRace;

  const preview = useMemo(() => {
    if (!race) return [];
    return buildMacrocycle({
      startAbsWeek: absWeek,
      raceAbsWeek: toAbsWeek(race.season, race.week),
      event: race.event,
      currentKm: chronicRunKm(athlete.history),
      peakKm,
      strengthSessions: strength,
    });
  }, [race, absWeek, athlete.history, peakKm, strength]);

  const scheduled = useMemo(() => {
    const out: { absWeek: number; plan: WeeklyPlan }[] = [];
    for (let w = absWeek; w < absWeek + 20; w++) out.push({ absWeek: w, plan: planForWeek(athlete, w) });
    return out;
  }, [athlete, absWeek]);
  const overrideCount = Object.keys(athlete.plan.overrides).length;
  const peakReached = Math.max(0, ...preview.filter((w) => w.plan.phase === 'peak').map((w) => w.plan.volumeKm));
  const capacity = tissueCapacityKm(athlete.physiology.durability);

  return (
    <div className="card">
      <h2>
        Periodisation
        <Tip>
          Builds a plan backwards from a target race: base, then build (adds quality), three peak weeks, a two-week taper (volume down 25–40 %,
          intensity kept), race week, and a recovery week. Volume never rises more than 10 % a week, with a down week every fourth loading
          week, so a short lead time may not reach the requested peak.
        </Tip>
      </h2>
      <p className="small muted" style={{ marginBottom: 6 }}>
        Next 20 weeks as scheduled ({overrideCount > 0 ? `${overrideCount} planned week${overrideCount === 1 ? '' : 's'}` : 'standard week only'}):
      </p>
      <PlanStrip weeks={scheduled} title="Scheduled weekly volume for the next 20 weeks, coloured by phase" />
      <PhaseLegend />

      {upcoming.length === 0 ? (
        <p className="muted small" style={{ marginTop: 12 }}>
          No races left this season. A new calendar arrives at the start of next season.
        </p>
      ) : (
        <>
          <div className="field" style={{ marginTop: 14 }}>
            <label htmlFor="race">Target race</label>
            <select id="race" value={race?.id ?? ''} onChange={(e) => setRaceId(e.target.value)}>
              {upcoming.map((r) => (
                <option key={r.id} value={r.id}>
                  W{r.week}: {r.name} ({r.week - week} wk away)
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="peak">
              Peak volume{' '}
              <span className="num">
                {peakKm} km {peakKm > capacity * 0.85 && <Pill tone="warning">above 85 % of tissue capacity</Pill>}
              </span>
            </label>
            <input id="peak" type="range" min={30} max={200} value={peakKm} onChange={(e) => setPeakKm(Number(e.target.value))} />
          </div>
          <div className="field">
            <label htmlFor="str">
              Strength sessions in base and build <span className="num">{strength}</span>
            </label>
            <input id="str" type="range" min={0} max={MAX_STRENGTH} value={strength} onChange={(e) => setStrength(Number(e.target.value))} />
          </div>
          {preview.length > 0 && (
            <>
              <p className="small muted">Preview{peakReached < peakKm - 2 ? `: safe progression only reaches ${peakReached} km by the peak` : ''}:</p>
              <PlanStrip weeks={preview} title="Preview of the generated plan" />
            </>
          )}
          <div className="row" style={{ marginTop: 10 }}>
            <button
              type="button"
              className="btn primary"
              disabled={preview.length === 0}
              onClick={() => {
                store.dispatch({ type: 'applyPlan', athleteId: athlete.id, weeks: preview });
                if (race && !race.entries.includes(athlete.id)) store.dispatch({ type: 'toggleEntry', raceId: race.id, athleteId: athlete.id });
              }}
            >
              Apply plan and enter race
            </button>
            <button type="button" className="btn" disabled={overrideCount === 0} onClick={() => store.dispatch({ type: 'clearOverrides', athleteId: athlete.id })}>
              Clear planned weeks
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function Charts({ athlete }: { athlete: Athlete }) {
  const recent = athlete.history.slice(-26);
  const labels = recent.map((r) => weekLabel(r.absWeek));
  const chronic = recent.map((_, i) => {
    const idx = athlete.history.length - recent.length + i;
    const window = athlete.history.slice(Math.max(0, idx - 4), idx);
    return window.length ? window.reduce((s, r) => s + r.load, 0) / window.length : null;
  });
  const statusesShown = [...new Set(recent.map((r) => r.status))].filter((s) => s !== 'fit');

  return (
    <div className="grid two">
      <div className="card">
        <h2>
          Weekly load
          <Tip>Bars are each week's load in load units, coloured by health status. The line is the chronic load: the previous four weeks' average, the ACWR denominator.</Tip>
        </h2>
        <TimeChart
          title="Weekly training load for the last 26 weeks"
          xLabels={labels}
          format={(v) => String(Math.round(v))}
          series={[
            { key: 'load', label: 'Load (LU)', color: STATUS_COLOR.fit, kind: 'bar', values: recent.map((r) => r.load), pointColors: recent.map((r) => STATUS_COLOR[r.status]) },
            { key: 'chronic', label: 'Chronic (4-wk avg)', color: 'var(--series-2)', kind: 'line', values: chronic },
          ]}
          extraLegend={statusesShown.map((s) => ({ label: s[0]?.toUpperCase() + s.slice(1), color: STATUS_COLOR[s] }))}
        />
      </div>
      <div className="card">
        <h2>
          Acute:chronic ratio
          <Tip>Shaded bands: 0.8–1.3 sweet spot (green), 1.3–1.5 caution (amber), above 1.5 danger (red).</Tip>
        </h2>
        <TimeChart
          title="Acute to chronic workload ratio for the last 26 weeks"
          xLabels={labels}
          yMin={0}
          yMax={2.5}
          format={(v) => v.toFixed(2)}
          bands={[
            { from: 0.8, to: 1.3, color: 'var(--good)', label: 'Sweet spot' },
            { from: 1.3, to: 1.5, color: 'var(--warning)', label: 'Caution' },
            { from: 1.5, to: 2.5, color: 'var(--critical)', label: 'Danger' },
          ]}
          series={[{ key: 'acwr', label: 'ACWR', color: 'var(--series-1)', kind: 'line', values: recent.map((r) => r.acwr) }]}
        />
      </div>
      <div className="card" style={{ gridColumn: '1 / -1' }}>
        <h2>
          Fitness, fatigue and form
          <Tip>
            Banister impulse–response model in load units. Fitness responds slowly (42-day time constant), fatigue quickly (7 days). Form is the
            gap between them. A taper lets fatigue fall below fitness just before a race.
          </Tip>
        </h2>
        <TimeChart
          title="Fitness, fatigue and form for the last 26 weeks"
          xLabels={labels}
          height={220}
          format={(v) => String(Math.round(v))}
          series={[
            { key: 'fitness', label: 'Fitness', color: 'var(--series-1)', kind: 'line', values: recent.map((r) => r.fitness) },
            { key: 'fatigue', label: 'Fatigue', color: 'var(--series-2)', kind: 'line', values: recent.map((r) => r.fatigue) },
            { key: 'form', label: 'Form', color: 'var(--series-3)', kind: 'line', values: recent.map((r) => r.form) },
          ]}
        />
      </div>
    </div>
  );
}

function Predictions({ athlete }: { athlete: Athlete }) {
  return (
    <div className="card">
      <h2>
        Race predictions
        <Tip>
          From VDOT (Daniels' equations), adjusted for event-specific speed and threshold, current form and condition. "Tapered" assumes form of
          +35 %. Race-day times vary by about 1 %.
        </Tip>
      </h2>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Event</th>
              <th>Now</th>
              <th>Tapered</th>
              <th>PB</th>
              <th>Season best</th>
            </tr>
          </thead>
          <tbody>
            {EVENT_CODES.map((e) => {
              const now = predictPerformance(athlete, e, e === 'XC' ? 1.06 : 1);
              const tapered = predictPerformance(athlete, e, e === 'XC' ? 1.06 : 1, 0.35);
              const pb = athlete.pbs[e];
              const sb = athlete.seasonBests[e];
              return (
                <tr key={e}>
                  <td className="small">
                    {EVENT_LABEL[e]}{' '}
                    <Tip>
                      VDOT {now.baseVdot.toFixed(1)} · event {(now.eventPct * 100).toFixed(1)}% · form {(now.formPct * 100).toFixed(1)}% · condition{' '}
                      {(now.conditionPct * 100).toFixed(1)}% → effective {now.effectiveVdot.toFixed(1)}
                      {e === 'XC' ? '. XC assumes a typical course (+6 %); PBs are not kept for XC.' : ''}
                    </Tip>
                  </td>
                  <td className="num">{formatTime(now.timeSec, e)}</td>
                  <td className="num">{formatTime(tapered.timeSec, e)}</td>
                  <td className="num">{pb ? formatTime(pb, e) : '–'}</td>
                  <td className="num">{sb ? formatTime(sb, e) : '–'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function InjuryHistory({ athlete }: { athlete: Athlete }) {
  const recentRisk = athlete.history.slice(-8).filter((r) => r.injuryRisk > 0);
  const avg = recentRisk.length ? recentRisk.reduce((s, r) => s + r.injuryRisk, 0) / recentRisk.length : 0;
  return (
    <div className="card">
      <h2>
        Injury history
        <Tip>An injury in the past 52 weeks raises the risk of the next one by 40 % (up to three), and the same injury is twice as likely to recur.</Tip>
      </h2>
      <p className="small soft" style={{ marginBottom: 8 }}>
        Average weekly risk over the last 8 weeks: <span className={`num`}>{(avg * 100).toFixed(1)}%</span> <Pill tone={riskTone(avg)}>{avg < 0.015 ? 'Low' : avg < 0.03 ? 'Elevated' : 'High'}</Pill>
      </p>
      {athlete.injuries.length === 0 ? (
        <p className="muted small">No time-loss injuries.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>When</th>
              <th>Injury</th>
              <th>Weeks out</th>
            </tr>
          </thead>
          <tbody>
            {[...athlete.injuries].reverse().map((i) => (
              <tr key={`${i.ailmentId}-${i.startAbsWeek}`}>
                <td className="small">{weekLabel(i.startAbsWeek)}</td>
                <td className="small">
                  {getAilment(i.ailmentId).name} <Tip>{getAilment(i.ailmentId).description}</Tip>
                </td>
                <td className="num">{i.weeksOut}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
