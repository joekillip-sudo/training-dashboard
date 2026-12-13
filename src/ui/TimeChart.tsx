import { useEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from 'react';

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
  kind: 'line' | 'bar';
  values: readonly (number | null)[];
  /** Per-point bar colours (e.g. injured weeks), falls back to `color`. */
  pointColors?: readonly (string | null)[];
  dashed?: boolean;
}

export interface ChartBand {
  from: number;
  to: number;
  color: string;
  label: string;
}

interface Props {
  title: string;
  xLabels: readonly string[];
  series: readonly ChartSeries[];
  bands?: readonly ChartBand[];
  yMin?: number;
  yMax?: number;
  height?: number;
  format: (v: number) => string;
  /** Extra legend entries for bar colours that do not belong to a series. */
  extraLegend?: readonly { label: string; color: string }[];
}

/** Tracks an element's rendered width so the chart draws at 1:1 and text stays legible. */
function useWidth<T extends HTMLElement>(fallback: number): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && Math.abs(w - width) > 1) setWidth(Math.round(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [width]);
  return [ref, width];
}

const PAD = { top: 10, right: 12, bottom: 24, left: 40 };

function niceTicks(min: number, max: number, count = 4): number[] {
  const span = max - min || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) ticks.push(Math.round(v * 1000) / 1000);
  return ticks;
}

export function TimeChart({ title, xLabels, series, bands = [], yMin, yMax, height = 200, format, extraLegend = [] }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const [wrapRef, W] = useWidth<HTMLDivElement>(560);
  const n = xLabels.length;

  const { lo, hi, ticks } = useMemo(() => {
    const values = series.flatMap((s) => s.values.filter((v): v is number => v !== null && Number.isFinite(v)));
    const dataMin = values.length ? Math.min(...values) : 0;
    const dataMax = values.length ? Math.max(...values) : 1;
    const lo0 = yMin ?? Math.min(0, dataMin);
    const hi0 = yMax ?? (dataMax <= lo0 ? lo0 + 1 : dataMax * 1.08);
    const t = niceTicks(lo0, hi0);
    return { lo: lo0, hi: Math.max(hi0, t.at(-1) ?? hi0), ticks: t };
  }, [series, yMin, yMax]);

  const innerW = W - PAD.left - PAD.right;
  const innerH = height - PAD.top - PAD.bottom;
  const slot = n > 0 ? innerW / n : innerW;
  const x = (i: number): number => PAD.left + slot * (i + 0.5);
  const y = (v: number): number => PAD.top + innerH - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo || 1)) * innerH;
  const baseline = y(Math.max(lo, Math.min(hi, 0)));

  const onMove = (e: MouseEvent<SVGSVGElement>): void => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect || n === 0) return;
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const i = Math.floor((px - PAD.left) / slot);
    setHover(i >= 0 && i < n ? i : null);
  };

  const labelEvery = Math.max(1, Math.ceil(n / 8));
  const bars = series.filter((s) => s.kind === 'bar');
  const barW = Math.max(2, (slot - 2) / Math.max(1, bars.length));

  return (
    <div className="chart" ref={wrapRef}>
      <div className="legend" aria-hidden="true">
        {series.map((s) => (
          <span key={s.key}>
            <span className={`key${s.kind === 'bar' ? ' box' : ''}`} style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
        {extraLegend.map((l) => (
          <span key={l.label}>
            <span className="key box" style={{ background: l.color }} />
            {l.label}
          </span>
        ))}
        {bands.map((b) => (
          <span key={b.label}>
            <span className="key box" style={{ background: b.color, opacity: 0.6 }} />
            {b.label}
          </span>
        ))}
      </div>
      <svg ref={ref} viewBox={`0 0 ${W} ${height}`} role="img" aria-label={title} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        {bands.map((b) => (
          <rect key={b.label} x={PAD.left} width={innerW} y={y(b.to)} height={Math.max(0, y(b.from) - y(b.to))} fill={b.color} opacity={0.18} />
        ))}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--grid)" strokeWidth={1} />
            <text x={PAD.left - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--muted)">
              {format(t)}
            </text>
          </g>
        ))}
        <line x1={PAD.left} x2={W - PAD.right} y1={baseline} y2={baseline} stroke="var(--axis)" strokeWidth={1} />
        {xLabels.map((l, i) =>
          i % labelEvery === 0 ? (
            <text key={`${l}-${i}`} x={x(i)} y={height - 6} textAnchor="middle" fontSize={11} fill="var(--muted)">
              {l}
            </text>
          ) : null,
        )}
        {bars.map((s, bi) =>
          s.values.map((v, i) => {
            if (v === null || !Number.isFinite(v)) return null;
            const top = y(Math.max(v, 0));
            const h = Math.max(0, baseline - top);
            const left = PAD.left + slot * i + 1 + bi * barW;
            return <rect key={`${s.key}-${i}`} x={left} y={top} width={Math.max(1, barW - 2)} height={h} rx={2} fill={s.pointColors?.[i] ?? s.color} opacity={hover === null || hover === i ? 1 : 0.55} />;
          }),
        )}
        {series
          .filter((s) => s.kind === 'line')
          .map((s) => {
            let d = '';
            let pen = false;
            s.values.forEach((v, i) => {
              if (v === null || !Number.isFinite(v)) {
                pen = false;
                return;
              }
              d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
              pen = true;
            });
            return <path key={s.key} d={d} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeDasharray={s.dashed ? '5 4' : undefined} />;
          })}
        {hover !== null && (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + innerH} stroke="var(--soft)" strokeWidth={1} strokeDasharray="3 3" />
            {series
              .filter((s) => s.kind === 'line')
              .map((s) => {
                const v = s.values[hover];
                return v === null || v === undefined ? null : <circle key={s.key} cx={x(hover)} cy={y(v)} r={4} fill={s.color} stroke="var(--card)" strokeWidth={2} />;
              })}
          </g>
        )}
      </svg>
      {hover !== null && (
        <div className="chart-tooltip" style={{ left: `${(x(hover) / W) * 100}%`, top: `${(PAD.top / height) * 100}%` }}>
          <div className="t">{xLabels[hover]}</div>
          {series.map((s) => {
            const v = s.values[hover];
            return (
              <div key={s.key}>
                <span className="key" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: s.pointColors?.[hover] ?? s.color, marginRight: 6 }} />
                {s.label}: <span className="num">{v === null || v === undefined ? '–' : format(v)}</span>
              </div>
            );
          })}
        </div>
      )}
      <details className="small muted" style={{ marginTop: 4 }}>
        <summary>Data table</summary>
        <div className="table-wrap" style={{ maxHeight: 220, overflowY: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th>Week</th>
                {series.map((s) => (
                  <th key={s.key}>{s.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {xLabels.map((l, i) => (
                <tr key={`${l}-${i}`}>
                  <td>{l}</td>
                  {series.map((s) => {
                    const v = s.values[i];
                    return (
                      <td key={s.key} className="num">
                        {v === null || v === undefined ? '–' : format(v)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
