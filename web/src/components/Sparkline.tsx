export default function Sparkline({
  values, width = 72, height = 24, refValue,
}: {
  values: number[];
  width?: number;
  height?: number;
  /** baseline (e.g. prev close) that decides up/down coloring; defaults to first value */
  refValue?: number;
}) {
  if (!values || values.length < 2) return <span className="muted" style={{ fontSize: 10 }}>—</span>;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * (width - 2) + 1;
    const y = height - 2 - ((v - min) / span) * (height - 4);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const base = refValue ?? values[0];
  const up = values[values.length - 1] >= base;
  const color = up ? 'var(--up-bright)' : 'var(--down-bright)';
  return (
    <svg width={width} height={height} style={{ display: 'block' }}>
      <polyline points={pts.join(' ')} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" opacity="0.9" />
    </svg>
  );
}
