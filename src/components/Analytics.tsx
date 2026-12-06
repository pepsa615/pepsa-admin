import type { ReactNode } from 'react';

export type ChartDatum = { label: string; value: number; color?: string };

const palette = ['#9d0208', '#0a2540', '#c48a1a', '#54708c', '#d65a5f', '#697386'];
const clean = (value: number) => (Number.isFinite(value) && value > 0 ? value : 0);

export function AnalyticsCard(props: {
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <section className="analytics-card">
      <header>
        <div>
          <p className="eyebrow">Analytics</p>
          <h2>{props.title}</h2>
        </div>
        {props.description ? <small>{props.description}</small> : null}
      </header>
      {props.children}
      {props.footer ? <footer className="analytics-card-footer">{props.footer}</footer> : null}
    </section>
  );
}

export function BarChart({
  data,
  valueLabel = (value) => String(value),
}: {
  data: ChartDatum[];
  valueLabel?: (value: number) => string;
}) {
  if (!data.length) {
    return <p className="muted">No chart data available for this period.</p>;
  }
  const values = data.map((item) => clean(item.value));
  const maximum = Math.max(...values, 1);
  return (
    <div
      className="bar-chart"
      role="img"
      aria-label={data.map((item) => `${item.label}: ${valueLabel(clean(item.value))}`).join(', ')}
    >
      {data.map((item, index) => {
        const value = clean(item.value);
        return (
          <div className="bar-chart-row" key={item.label}>
            <span title={item.label}>{item.label}</span>
            <div className="bar-chart-track" aria-hidden="true">
              <i
                style={{
                  width: `${(value / maximum) * 100}%`,
                  background: item.color ?? palette[index % palette.length],
                }}
              />
            </div>
            <strong>{valueLabel(value)}</strong>
          </div>
        );
      })}
    </div>
  );
}

export function DonutChart({
  data,
  centerLabel,
  centerValue,
}: {
  data: ChartDatum[];
  centerLabel: string;
  centerValue: string | number;
}) {
  if (!data.length) {
    return <p className="muted">No distribution data available.</p>;
  }
  const normalized = data.map((item) => ({ ...item, value: clean(item.value) }));
  const total = normalized.reduce((sum, item) => sum + item.value, 0);
  let cursor = 0;
  const segments = total
    ? normalized.map((item, index) => {
        const start = (cursor / total) * 360;
        cursor += item.value;
        const end = (cursor / total) * 360;
        return `${item.color ?? palette[index % palette.length]} ${start}deg ${end}deg`;
      })
    : ['#e8ebe8 0deg 360deg'];
  return (
    <div
      className="donut-layout"
      role="img"
      aria-label={normalized.map((item) => `${item.label}: ${item.value}`).join(', ')}
    >
      <div
        className="donut"
        style={{ background: `conic-gradient(${segments.join(',')})` }}
        aria-hidden="true"
      >
        <div>
          <strong>{centerValue}</strong>
          <span>{centerLabel}</span>
        </div>
      </div>
      <ul className="chart-legend">
        {normalized.map((item, index) => (
          <li key={item.label}>
            <i style={{ background: item.color ?? palette[index % palette.length] }} />
            <span>{item.label}</span>
            <strong>{item.value}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Simple sparkline-style area for daily series without adding chart libraries. */
export function TrendBars({
  points,
  valueKey,
  labelKey = 'date',
  valueLabel = (value) => String(value),
}: {
  points: Array<Record<string, unknown>>;
  valueKey: string;
  labelKey?: string;
  valueLabel?: (value: number) => string;
}) {
  const data = points.map((point) => ({
    label: String(point[labelKey] ?? ''),
    value: Number(point[valueKey] ?? 0) || 0,
  }));
  if (!data.length) return <p className="muted">No trend data for this window.</p>;
  const maximum = Math.max(...data.map((item) => item.value), 1);
  return (
    <div className="trend-bars" role="img" aria-label="Trend">
      {data.map((item) => (
        <div key={item.label} className="trend-bars-col" title={`${item.label}: ${valueLabel(item.value)}`}>
          <i style={{ height: `${(item.value / maximum) * 100}%` }} />
          <span>{item.label.slice(5)}</span>
        </div>
      ))}
    </div>
  );
}
