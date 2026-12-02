// Describe Image stimuli, drawn from the item's data so the figures on screen are
// exactly the figures content scoring checks for. Unlike an analytics chart, every
// value is printed: the task is to read exact numbers aloud.
import type { Visual as VisualData } from '../content/schemas.ts';
import styles from './Visual.module.css';

/** Categorical colours in fixed order (validated for colour-blind separation on white). */
const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17'];
const color = (index: number) => SERIES[index % SERIES.length]!;

const W = 640;
const H = 380;
const PLOT = { left: 64, right: 620, top: 24, bottom: 316 };

const format = (value: number) => value.toLocaleString('en-AU', { maximumFractionDigits: 2 });

/** A round axis maximum just above the data, and four evenly spaced ticks. */
function axis(maxValue: number): { max: number; ticks: number[] } {
  const rough = Math.max(maxValue, 1) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rough)!;
  const max = step * Math.ceil(Math.max(maxValue, 1) / step);
  return { max, ticks: Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step) };
}

type SeriesChart = Extract<VisualData, { kind: 'bar' | 'line' }>;

function Legend({ names }: { names: string[] }) {
  if (names.length < 2) return null;
  return (
    <ul className={styles.legend}>
      {names.map((name, i) => (
        <li key={name}>
          <span className={styles.swatch} style={{ background: color(i) }} />
          {name}
        </li>
      ))}
    </ul>
  );
}

function SeriesPlot({ chart }: { chart: SeriesChart }) {
  const { max, ticks } = axis(Math.max(...chart.series.flatMap((s) => s.values)));
  const y = (value: number) => PLOT.bottom - (value / max) * (PLOT.bottom - PLOT.top);
  const band = (PLOT.right - PLOT.left) / chart.categories.length;
  const centre = (i: number) => PLOT.left + band * (i + 0.5);
  const barWidth = Math.min(48, (band * 0.7) / chart.series.length);
  const fontSize = chart.series.length * chart.categories.length > 12 ? 10 : 12;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={styles.plot} aria-hidden="true">
      {ticks.map((tick) => (
        <g key={tick}>
          <line x1={PLOT.left} x2={PLOT.right} y1={y(tick)} y2={y(tick)} className={styles.grid} />
          <text x={PLOT.left - 8} y={y(tick) + 4} textAnchor="end" className={styles.axisText}>
            {format(tick)}
          </text>
        </g>
      ))}
      <line x1={PLOT.left} x2={PLOT.right} y1={PLOT.bottom} y2={PLOT.bottom} className={styles.baseline} />
      {chart.categories.map((category, i) => (
        <text key={category} x={centre(i)} y={PLOT.bottom + 18} textAnchor="middle" className={styles.axisText}>
          {category}
        </text>
      ))}
      <text x={14} y={(PLOT.top + PLOT.bottom) / 2} textAnchor="middle" transform={`rotate(-90 14 ${(PLOT.top + PLOT.bottom) / 2})`} className={styles.axisTitle}>
        {chart.yLabel}
        {chart.unit ? ` (${chart.unit})` : ''}
      </text>
      {chart.xLabel && (
        <text x={(PLOT.left + PLOT.right) / 2} y={H - 8} textAnchor="middle" className={styles.axisTitle}>
          {chart.xLabel}
        </text>
      )}

      {chart.series.map((series, s) => (
        <g key={series.name}>
          {chart.kind === 'line' && (
            <polyline points={series.values.map((v, i) => `${centre(i)},${y(v)}`).join(' ')} fill="none" stroke={color(s)} strokeWidth={2} />
          )}
          {series.values.map((value, i) => {
            const x = chart.kind === 'bar' ? centre(i) + (s - (chart.series.length - 1) / 2) * (barWidth + 2) : centre(i);
            // On a line graph only the highest point at each position is labelled above it;
            // the others go below, so the numbers of two close lines do not collide.
            const highest = Math.max(...chart.series.map((other) => other.values[i] ?? value));
            const labelY = chart.kind === 'line' && value < highest ? y(value) + 18 : y(value) - 8;
            return (
              // Categories are fixed data, so the position is a stable key.
              // oxlint-disable-next-line react/no-array-index-key
              <g key={i}>
                {chart.kind === 'bar' ? (
                  <rect x={x - barWidth / 2} y={y(value)} width={barWidth} height={PLOT.bottom - y(value)} rx={3} fill={color(s)} />
                ) : (
                  <circle cx={x} cy={y(value)} r={4.5} fill={color(s)} stroke="#fff" strokeWidth={2} />
                )}
                <text x={x} y={labelY} textAnchor="middle" className={styles.value} style={{ fontSize }}>
                  {format(value)}
                </text>
              </g>
            );
          })}
        </g>
      ))}
    </svg>
  );
}

function Pie({ chart }: { chart: Extract<VisualData, { kind: 'pie' }> }) {
  const total = chart.slices.reduce((sum, slice) => sum + slice.value, 0);
  const cx = 190;
  const cy = 190;
  const r = 150;
  const point = (fraction: number, radius: number) => {
    const angle = fraction * 2 * Math.PI - Math.PI / 2;
    return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)] as const;
  };
  const ends = chart.slices.map((_, i) => chart.slices.slice(0, i + 1).reduce((sum, slice) => sum + slice.value, 0) / total);
  return (
    <div className={styles.pieRow}>
      <svg viewBox="0 0 380 380" className={styles.pie} aria-hidden="true">
        {chart.slices.map((slice, i) => {
          const from = ends[i - 1] ?? 0;
          const to = ends[i]!;
          const [x1, y1] = point(from, r);
          const [x2, y2] = point(to, r);
          const [lx, ly] = point((from + to) / 2, r * 0.65);
          return (
            <g key={slice.label}>
              <path d={`M${cx},${cy} L${x1},${y1} A${r},${r} 0 ${to - from > 0.5 ? 1 : 0} 1 ${x2},${y2} Z`} fill={color(i)} stroke="#fff" strokeWidth={2} />
              <text x={lx} y={ly + 5} textAnchor="middle" className={styles.value} style={{ fontSize: 17 }}>
                {format(slice.value)}
                {chart.unit}
              </text>
            </g>
          );
        })}
      </svg>
      <ul className={`${styles.legend} ${styles.column}`}>
        {chart.slices.map((slice, i) => (
          <li key={slice.label}>
            <span className={styles.swatch} style={{ background: color(i) }} />
            {slice.label}: {format(slice.value)}
            {chart.unit}
          </li>
        ))}
      </ul>
    </div>
  );
}

function DataTable({ chart }: { chart: Extract<VisualData, { kind: 'table' }> }) {
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          {chart.columns.map((column) => (
            <th key={column} scope="col">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {chart.rows.map((row) => (
          <tr key={String(row[0])}>
            {row.map((cell, i) => (
              // Columns are fixed data, so the position is a stable key.
              // oxlint-disable-next-line react/no-array-index-key
              <td key={i}>{typeof cell === 'number' ? format(cell) : cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Process({ chart }: { chart: Extract<VisualData, { kind: 'process' }> }) {
  return (
    <>
      <ol className={styles.process}>
        {chart.steps.map((step, i) => (
          <li key={step.label}>
            <span className={styles.stepNumber}>{i + 1}</span>
            <strong>{step.label}</strong>
            {step.detail && <span>{step.detail}</span>}
          </li>
        ))}
      </ol>
      {chart.cyclic && <p className={styles.cycle}>↺ After step {chart.steps.length}, the cycle returns to step 1.</p>}
    </>
  );
}

function MapPlan({ chart }: { chart: Extract<VisualData, { kind: 'map' }> }) {
  const scale = 4;
  // The compass sits in its own margin to the right of the plan, clear of every region.
  const margin = 36;
  return (
    <svg viewBox={`0 0 ${100 * scale + 2 + margin} ${100 * scale + 2}`} className={styles.map} aria-hidden="true">
      <rect x={1} y={1} width={100 * scale} height={100 * scale} className={styles.mapEdge} />
      {chart.regions.map((region, i) => (
        <g key={region.label}>
          <rect x={region.x * scale + 1} y={region.y * scale + 1} width={region.width * scale} height={region.height * scale} fill={color(i)} fillOpacity={0.25} stroke={color(i)} strokeWidth={2} />
          <text x={(region.x + region.width / 2) * scale} y={(region.y + region.height / 2) * scale + 4} textAnchor="middle" className={styles.value}>
            {region.label}
          </text>
        </g>
      ))}
      <text x={100 * scale + 2 + margin / 2} y={22} textAnchor="middle" className={styles.axisTitle}>
        N ↑
      </text>
    </svg>
  );
}

/** A plain-text reading of the image for screen readers. */
export function describeVisual(image: VisualData): string {
  switch (image.kind) {
    case 'bar':
    case 'line':
      return `${image.kind === 'bar' ? 'Bar chart' : 'Line graph'}: ${image.title}. ${image.series
        .map((s) => `${s.name}: ${s.values.map((v, i) => `${image.categories[i]} ${format(v)}${image.unit}`).join(', ')}`)
        .join('. ')}.`;
    case 'pie':
      return `Pie chart: ${image.title}. ${image.slices.map((s) => `${s.label} ${format(s.value)}${image.unit}`).join(', ')}.`;
    case 'table':
      return `Table: ${image.title}.`;
    case 'process':
      return `Process diagram: ${image.title}. ${image.steps.map((s, i) => `${i + 1}. ${s.label}`).join(' ')}`;
    case 'map':
      return `Plan: ${image.title}. ${image.regions.map((r) => r.label).join(', ')}.`;
  }
}

export function Visual({ image }: { image: VisualData }) {
  const isSeries = image.kind === 'bar' || image.kind === 'line';
  return (
    <figure className={styles.figure} role="img" aria-label={describeVisual(image)}>
      <figcaption className={styles.title}>{image.title}</figcaption>
      {isSeries && <Legend names={image.series.map((s) => s.name)} />}
      {isSeries && <SeriesPlot chart={image} />}
      {image.kind === 'pie' && <Pie chart={image} />}
      {image.kind === 'table' && <DataTable chart={image} />}
      {image.kind === 'process' && <Process chart={image} />}
      {image.kind === 'map' && <MapPlan chart={image} />}
    </figure>
  );
}
