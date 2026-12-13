/**
 * Season calendar. Week 1 is the first week of October, so a season runs
 * cross country in autumn and winter, road in early spring, and track in summer.
 */
import type { Rng } from './rng';
import type { EventCode, RaceEvent, RaceTier } from './types';

export const WEEKS_PER_SEASON = 52;

interface Fixture {
  week: number;
  name: string;
  event: EventCode;
  tier: RaceTier;
  /** XC courses vary; a range for the course factor, or a fixed 1 on track and road. */
  course: [number, number];
}

const FIXTURES: readonly Fixture[] = [
  { week: 3, name: 'League XC Round 1', event: 'XC', tier: 'club', course: [1.03, 1.07] },
  { week: 8, name: 'League XC Round 2', event: 'XC', tier: 'club', course: [1.04, 1.09] },
  { week: 12, name: 'County XC Championships', event: 'XC', tier: 'regional', course: [1.04, 1.08] },
  { week: 18, name: 'Inter-Counties XC', event: 'XC', tier: 'national', course: [1.04, 1.09] },
  { week: 22, name: 'National XC Championships', event: 'XC', tier: 'national', course: [1.06, 1.11] },
  { week: 26, name: 'Spring Road 10K', event: '10000m', tier: 'regional', course: [1, 1] },
  { week: 31, name: 'Open Track Meet: 1500 m', event: '1500m', tier: 'club', course: [1, 1] },
  { week: 32, name: 'Open Track Meet: 5000 m', event: '5000m', tier: 'club', course: [1, 1] },
  { week: 34, name: 'National 10,000 m Championships', event: '10000m', tier: 'national', course: [1, 1] },
  { week: 36, name: 'Regional Track Championships: 1500 m', event: '1500m', tier: 'regional', course: [1, 1] },
  { week: 37, name: 'Regional Track Championships: 5000 m', event: '5000m', tier: 'regional', course: [1, 1] },
  { week: 41, name: 'National Track Championships: 1500 m', event: '1500m', tier: 'national', course: [1, 1] },
  { week: 42, name: 'National Track Championships: 5000 m', event: '5000m', tier: 'national', course: [1, 1] },
  { week: 45, name: 'International Invitational: 5000 m', event: '5000m', tier: 'international', course: [1, 1] },
];

export function generateCalendar(rng: Rng, season: number): RaceEvent[] {
  return FIXTURES.map((f) => ({
    id: `s${season}-w${f.week}-${f.event}`,
    name: f.name,
    event: f.event,
    tier: f.tier,
    week: f.week,
    season,
    courseFactor: Math.round(rng.range(f.course[0], f.course[1]) * 1000) / 1000,
    entries: [],
    results: null,
    withdrawn: [],
  }));
}

const MONTHS = ['Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep'];

/** Approximate month for a season week, for display. */
export function monthOfWeek(week: number): string {
  const idx = Math.min(11, Math.floor(((week - 1) * 12) / WEEKS_PER_SEASON));
  return MONTHS[idx] ?? 'Oct';
}

export function seasonPart(week: number): string {
  if (week <= 22) return 'Cross country season';
  if (week <= 28) return 'Spring road season';
  if (week <= 46) return 'Track season';
  return 'Transition';
}

/** Converts a season and week to the save's absolute week index. */
export function toAbsWeek(season: number, week: number): number {
  return (season - 1) * WEEKS_PER_SEASON + (week - 1);
}

export function fromAbsWeek(absWeek: number): { season: number; week: number } {
  const season = Math.floor(absWeek / WEEKS_PER_SEASON) + 1;
  return { season, week: absWeek - (season - 1) * WEEKS_PER_SEASON + 1 };
}
