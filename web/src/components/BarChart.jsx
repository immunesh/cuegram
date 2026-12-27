import { useMemo, useRef, useState } from 'react';

// Single-series daily column chart: thin columns (<=24px) with a 4px rounded tip
// and square base, recessive grid, per-column hover tooltip with a full-height hit area.
// Fill #12a86c passes the palette validator against the dark chart surface.
const FILL = '#12a86c';

/** Round a step up to 1, 2 or 5 × 10^n so tick labels stay readable. */
function niceStep(v) {
  const exp = 10 ** Math.floor(Math.log10(v));
  const f = v / exp;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * exp;
}

export default function BarChart({ data, format = (v) => String(v), label }) {
  const [hover, setHover] = useState(null);
  const box = useRef(null);
  const W = 900, H = 260, L = 56, R = 12, T = 16, B = 30;
  const { max, ticks } = useMemo(() => {
    const top = Math.max(0, ...data.map((d) => d.value));
    // Integer metrics (counts) never get fractional ticks.
    const integer = data.every((d) => Number.isInteger(d.value));
    let step = top > 0 ? niceStep(top / 4) : 1;
    if (integer) step = Math.max(1, Math.round(step));
    const m = Math.max(step, Math.ceil(top / step) * step);
    return { max: m, ticks: Array.from({ length: Math.round(m / step) + 1 }, (_, i) => i * step) };
  }, [data]);
  const slot = (W - L - R) / Math.max(1, data.length);
  const bw = Math.min(24, slot * 0.7);
  const y = (v) => T + (H - T - B) * (1 - v / max);
  const labelEvery = Math.ceil(data.length / 10);
  const peak = data.reduce((best, d, i) => (d.value > (data[best]?.value ?? -1) ? i : best), 0);

  const bar = (d, i) => {
    const x = L + i * slot + (slot - bw) / 2;
    const top = y(d.value);
    const h = H - B - top;
    if (h <= 0.5) return null;
    const r = Math.min(4, h, bw / 2);
    // Rounded at the data end only, square on the baseline.
    const path = `M${x},${H - B} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${H - B} Z`;
    return <path key={d.key} d={path} fill={FILL} opacity={hover === null || hover === i ? 1 : 0.55} />;
  };

  return (
    <div ref={box} style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label={label} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth="1" strokeDasharray={t === 0 ? '' : '2 4'} />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{format(t)}</text>
          </g>
        ))}
        {data.map(bar)}
        {data[peak]?.value > 0 && hover === null && (
          <text x={L + peak * slot + slot / 2} y={y(data[peak].value) - 6} textAnchor="middle" fontSize="11" fill="var(--text-2)">{format(data[peak].value)}</text>
        )}
        {data.map((d, i) => (i % labelEvery === 0 ? (
          <text key={`l${d.key}`} x={L + i * slot + slot / 2} y={H - 10} textAnchor="middle" fontSize="11" fill="var(--muted)">{d.label}</text>
        ) : null))}
        {data.map((d, i) => (
          <rect key={`h${d.key}`} x={L + i * slot} y={T} width={slot} height={H - T - B} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
      </svg>
      {hover !== null && data[hover] && (
        <div style={{
          position: 'absolute', pointerEvents: 'none', top: 8,
          left: `calc(${((L + hover * slot + slot / 2) / W) * 100}% + ${hover > data.length * 0.7 ? -150 : 12}px)`,
          background: 'var(--surface-3)', border: '1px solid var(--border-2)', borderRadius: 8, padding: '8px 10px', fontSize: 13, minWidth: 130, boxShadow: 'var(--shadow)',
        }}>
          <div className="muted" style={{ fontSize: 12 }}>{data[hover].full || data[hover].label}</div>
          <div style={{ fontWeight: 700 }}>{format(data[hover].value)}</div>
          {data[hover].detail && <div className="muted" style={{ fontSize: 12 }}>{data[hover].detail}</div>}
        </div>
      )}
    </div>
  );
}
