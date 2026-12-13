# Squad: distance running manager

A coaching career sim for a squad of middle and long distance runners. You set each athlete's weekly volume, intensity and strength work, build periodised plans towards target races, and manage the trade-off between fitness and injury.

![Athlete screen: plan editor with live injury risk, periodisation preview, and load, ACWR and form charts](docs/athlete-screen.png)

```bash
npm install
npm run dev        # play at http://localhost:5173
npm test           # Vitest suite for the simulation
npm run build      # typecheck (tsc --noEmit) and production bundle
```

## Architecture

```
src/
  sim/              pure TypeScript, no React or DOM: deterministic, unit-tested
    types.ts          domain types (athletes, plans, health states, races, inbox)
    rng.ts            seeded mulberry32 PRNG; its state is part of the save
    load.ts           load units, Banister fitness/fatigue, ACWR, zones
    injury.ts         injury and illness catalogue, risk model, return-to-run protocol
    adaptation.ts     weekly physiological adaptation and ageing
    performance.ts    Daniels VDOT race-time model, form effect, race fields
    periodisation.ts  macrocycle builder (base → build → peak → taper → race → recovery)
    calendar.ts       season fixtures and week/season maths
    squad.ts          new-game generation
    engine.ts         advanceWeek: the pure weekly career loop
    actions.ts        gameReducer: every player action
    schema.ts         save serialisation and runtime validation of untrusted saves
  state/
    store.ts          external store over the reducer + useSyncExternalStore hook
    persistence.ts    localStorage autosave, JSON export and import
  ui/               React components (squad, athlete, calendar, inbox, charts)
```

The UI never computes simulation state. It dispatches actions to `gameReducer`, and reads slices through stable selectors. A multi-week advance runs entirely inside the reducer, so React renders once per click however many weeks pass. `advanceWeek` is pure: the RNG state is stored in the game state, so the same save always produces the same future (the tests check this, including across a save/load round trip).

## The model

**Load.** An easy km is 1 load unit (LU), a km at threshold pace or faster is 2.2 LU, a strength session 12 LU, and cross-training counts its own LU. Racing adds the race distance plus 5 km warm-up and cool-down, all counted as quality.

**Fitness, fatigue, form.** Banister impulse–response with 42-day (fitness) and 7-day (fatigue) time constants, at weekly resolution. Form is (fitness − fatigue) / fitness. Below −30 % is overreached, and three such weeks in a row is non-functional overreaching: gains are blunted, illness risk doubles and race performance drops 2 %. A two-week taper (volume −25 % then −40 %, intensity held) lifts form to around +30–45 %, worth up to 3 % of VDOT on race day.

**Acute:chronic workload ratio.** This week's load over the mean of the previous four weeks (uncoupled), floored at a minimum chronic load and capped at 3. Zones: < 0.8 underloaded, 0.8–1.3 sweet spot, 1.3–1.5 caution, > 1.5 danger.

**Injury.** Weekly probability is `1 − exp(−0.011 × Π multipliers)`. The multipliers cover ACWR, volume against tissue capacity (from durability), quality share, fatigue, injuries in the past 52 weeks, age over 30, strength work (protective) and being in a return-to-run protocol. A well-managed athlete runs at about 1 % a week, roughly 0.5–0.7 time-loss injuries a season. Volume-driven risk produces mostly bone stress injuries, and intensity-driven risk mostly muscle and tendon injuries. A previous injury makes the same one twice as likely to recur. After the time out, a staged return-to-run protocol caps volume (rising to 90 % of pre-injury chronic km) and quality (8 %).

**Adaptation.** Each week's training supports a level for each quality: aerobic from volume, threshold from quality km, speed from fast-running share and strength work. Each quality moves a few percent of the gap towards that level each week (a time constant of about a season), capped at the athlete's genetic ceiling. Trainability falls with age. From 31, aerobic capacity, speed and their ceilings decline each season. Durability rises slowly with consistent training in the ACWR sweet spot and with strength work.

**Racing.** Aerobic rating maps to VDOT (35 + rating / 2, ×0.9 for women). Race times come from Daniels' oxygen-cost and %VO2max-sustainable equations, solved by bisection, then adjusted for event-specific speed and threshold, form, and condition. Race-day noise is 1 % (log-normal). Rival fields are generated per tier and sex.

## Saves

Autosave goes to `localStorage` after every action. Export and Import move a JSON save between browsers. Every field of a loaded save is validated (`sim/schema.ts`), so a corrupt or hand-edited save is rejected with the path of the bad field, and the game starts fresh rather than crashing.
