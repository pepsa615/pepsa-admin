import type { ReactNode } from 'react';

export type ChartDatum = { label: string; value: number; color?: string };

const palette = ['#9d0208', '#d65a5f', '#e6a4a7', '#355e4a', '#d59b31', '#69736d'];
const clean = (value: number) => (Number.isFinite(value) && value > 0 ? value : 0);

export function AnalyticsCard(props: {
  title: string;
  description?: string;
  children: ReactNode;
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
    </section>
  );
}

export function BarChart({ data, valueLabel = (value) => String(value) }: {
  data: ChartDatum[];
  valueLabel?: (value: number) => string;
}) {
  const values = data.map((item) => clean(item.value));
  const maximum = Math.max(...values, 1);
  return (
    <div className="bar-chart" role="img" aria-label={data.map((item) => `${item.label}: ${valueLabel(clean(item.value))}`).join(', ')}>
      {data.map((item, index) => {
        const value = clean(item.value);
        return (
          <div className="bar-chart-row" key={item.label}>
            <span>{item.label}</span>
            <div className="bar-chart-track" aria-hidden="true">
              <i style={{ width: `${(value / maximum) * 100}%`, background: item.color ?? palette[index % palette.length] }} />
            </div>
            <strong>{valueLabel(value)}</strong>
          </div>
        );
      })}
    </div>
  );
}

export function DonutChart({ data, centerLabel, centerValue }: {
  data: ChartDatum[];
  centerLabel: string;
  centerValue: string | number;
}) {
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
    <div className="donut-layout" role="img" aria-label={normalized.map((item) => `${item.label}: ${item.value}`).join(', ')}>
      <div className="donut" style={{ background: `conic-gradient(${segments.join(',')})` }} aria-hidden="true">
        <div><strong>{centerValue}</strong><span>{centerLabel}</span></div>
      </div>
      <ul className="chart-legend">
        {normalized.map((item, index) => (
          <li key={item.label}>
            <i style={{ background: item.color ?? palette[index % palette.length] }} />
            <span>{item.label}</span><strong>{item.value}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
