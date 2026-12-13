import { useId, type ReactNode } from 'react';
import { getAilment } from '../sim/injury';
import { ACWR_ZONE_LABEL, FORM_ZONE_LABEL, acwrZone, formZone, type AcwrZone, type FormZone } from '../sim/load';
import type { HealthStatus } from '../sim/types';

export type Tone = 'good' | 'warning' | 'serious' | 'critical' | 'info';

/** An info button that shows an explanation on hover or keyboard focus. */
export function Tip({ children, label = 'More information' }: { children: ReactNode; label?: string }) {
  const id = useId();
  return (
    <span className="tip">
      <button type="button" className="tip-btn" aria-label={label} aria-describedby={id}>
        i
      </button>
      <span role="tooltip" id={id} className="tip-body">
        {children}
      </span>
    </span>
  );
}

export function Pill({ tone, children, title }: { tone: Tone; children: ReactNode; title?: string }) {
  return (
    <span className={`pill ${tone}`} title={title}>
      <span className="dot" aria-hidden="true" />
      {children}
    </span>
  );
}

export function healthLabel(h: HealthStatus): { tone: Tone; text: string; detail: string } {
  switch (h.kind) {
    case 'fit':
      return { tone: 'good', text: 'Fit', detail: 'Available for full training and racing.' };
    case 'injured':
      return {
        tone: 'critical',
        text: `Injured · ${h.weeksRemaining} wk`,
        detail: `${getAilment(h.ailmentId).name}. ${h.weeksRemaining} of ${h.totalWeeks} weeks remaining before return to running.`,
      };
    case 'ill':
      return { tone: 'serious', text: `Ill · ${h.weeksRemaining} wk`, detail: getAilment(h.ailmentId).name };
    case 'returning':
      return {
        tone: 'warning',
        text: `Returning ${h.stage}/${h.totalStages}`,
        detail: `Return-to-run stage ${h.stage} of ${h.totalStages} after ${getAilment(h.ailmentId).name}. Volume and intensity are capped.`,
      };
  }
}

export function HealthPill({ health }: { health: HealthStatus }) {
  const l = healthLabel(health);
  return (
    <Pill tone={l.tone} title={l.detail}>
      {l.text}
    </Pill>
  );
}

const ACWR_TONE: Record<AcwrZone, Tone> = { low: 'info', optimal: 'good', caution: 'warning', danger: 'critical' };
const FORM_TONE: Record<FormZone, Tone> = { overreached: 'critical', fatigued: 'warning', neutral: 'info', fresh: 'good', detraining: 'serious' };
const TONE_VAR: Record<Tone, string> = { good: 'var(--good)', warning: 'var(--warning)', serious: 'var(--serious)', critical: 'var(--critical)', info: 'var(--accent)' };

export function AcwrMeter({ value }: { value: number }) {
  const zone = acwrZone(value);
  const tone = ACWR_TONE[zone];
  return (
    <div className="meter" title={`ACWR ${value.toFixed(2)}: ${ACWR_ZONE_LABEL[zone]}`}>
      <div className="track" aria-hidden="true">
        <div className="fill" style={{ left: 0, width: `${Math.min(100, (value / 2) * 100)}%`, background: TONE_VAR[tone] }} />
        <div className="zero" style={{ left: '40%' }} />
        <div className="zero" style={{ left: '65%' }} />
      </div>
      <span className="val">{value.toFixed(2)}</span>
      <Pill tone={tone}>{ACWR_ZONE_LABEL[zone]}</Pill>
    </div>
  );
}

export function FormMeter({ ratio }: { ratio: number }) {
  const zone = formZone(ratio);
  const tone = FORM_TONE[zone];
  // Scale −60 % to +60 % with zero in the middle.
  const clamped = Math.max(-0.6, Math.min(0.6, ratio));
  const left = ratio >= 0 ? 50 : 50 + (clamped / 0.6) * 50;
  const width = (Math.abs(clamped) / 0.6) * 50;
  return (
    <div className="meter" title={`Form ${(ratio * 100).toFixed(0)} %: ${FORM_ZONE_LABEL[zone]}`}>
      <div className="track" aria-hidden="true">
        <div className="fill" style={{ left: `${left}%`, width: `${width}%`, background: TONE_VAR[tone] }} />
        <div className="zero" style={{ left: '50%' }} />
      </div>
      <span className="val">{ratio >= 0 ? '+' : ''}{(ratio * 100).toFixed(0)}%</span>
      <Pill tone={tone}>{FORM_ZONE_LABEL[zone]}</Pill>
    </div>
  );
}

export function riskTone(p: number): Tone {
  if (p < 0.015) return 'good';
  if (p < 0.03) return 'warning';
  if (p < 0.06) return 'serious';
  return 'critical';
}

export function RiskPill({ probability }: { probability: number }) {
  return <Pill tone={riskTone(probability)}>{(probability * 100).toFixed(1)}%</Pill>;
}

export function AttributeBar({ label, value, potential, tip }: { label: string; value: number; potential?: number; tip: string }) {
  return (
    <div className="attr">
      <span className="soft small row">
        {label} <Tip>{tip}</Tip>
      </span>
      <div className="bar" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)}>
        <div className="cur" style={{ width: `${value}%` }} />
        {potential !== undefined && <div className="pot" style={{ left: `calc(${potential}% - 1px)` }} title={`Ceiling ${Math.round(potential)}`} />}
      </div>
      <span className="num small">
        {Math.round(value)}
        {potential !== undefined && <span className="muted"> / {Math.round(potential)}</span>}
      </span>
    </div>
  );
}

export function Stat({ k, v, tip }: { k: string; v: ReactNode; tip?: string }) {
  return (
    <div className="stat">
      <div className="k row">
        {k} {tip && <Tip>{tip}</Tip>}
      </div>
      <div className="v">{v}</div>
    </div>
  );
}
