import {
  Area,
  AreaChart,
  Bar,
  BarChart as RechartsBarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

const palette = ['#9d0208', '#0a2540', '#3d8bfd', '#c48a1a', '#0d9488', '#697386', '#d65a5f'];

export type SeriesPoint = { label: string; value: number; [key: string]: string | number };
export type MultiSeriesPoint = { label: string } & Record<string, string | number>;

const tipStyle = {
  borderRadius: 8,
  border: '1px solid #e6e9ec',
  boxShadow: '0 8px 24px rgba(10,37,64,0.08)',
  fontSize: 12,
};

export function TrendAreaChart(props: {
  data: SeriesPoint[];
  valueLabel?: string;
  color?: string;
  height?: number;
}) {
  if (!props.data.length) return <p className="muted">No trend data for this period.</p>;
  return (
    <div className="chart-frame" style={{ height: props.height ?? 240 }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={props.data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={props.color ?? palette[0]} stopOpacity={0.28} />
              <stop offset="100%" stopColor={props.color ?? palette[0]} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#edf0f3" vertical={false} />
          <XAxis dataKey="label" tick={{ fill: '#697386', fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fill: '#697386', fontSize: 11 }} axisLine={false} tickLine={false} width={42} />
          <Tooltip contentStyle={tipStyle} />
          <Area
            type="monotone"
            dataKey="value"
            name={props.valueLabel ?? 'Value'}
            stroke={props.color ?? palette[0]}
            fill="url(#trendFill)"
            strokeWidth={2}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function ComparisonBarChart(props: {
  data: SeriesPoint[];
  valueLabel?: string;
  height?: number;
  horizontal?: boolean;
}) {
  if (!props.data.length) return <p className="muted">No comparison data available.</p>;
  return (
    <div className="chart-frame" style={{ height: props.height ?? 240 }}>
      <ResponsiveContainer width="100%" height="100%">
        <RechartsBarChart
          data={props.data}
          layout={props.horizontal ? 'vertical' : 'horizontal'}
          margin={{ top: 8, right: 8, left: props.horizontal ? 24 : 0, bottom: 0 }}
        >
          <CartesianGrid stroke="#edf0f3" vertical={!props.horizontal} horizontal={props.horizontal !== false} />
          {props.horizontal ? (
            <>
              <XAxis type="number" tick={{ fill: '#697386', fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis
                type="category"
                dataKey="label"
                width={90}
                tick={{ fill: '#697386', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
            </>
          ) : (
            <>
              <XAxis dataKey="label" tick={{ fill: '#697386', fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: '#697386', fontSize: 11 }} axisLine={false} tickLine={false} width={42} />
            </>
          )}
          <Tooltip contentStyle={tipStyle} />
          <Bar dataKey="value" name={props.valueLabel ?? 'Value'} radius={[6, 6, 0, 0]}>
            {props.data.map((_, index) => (
              <Cell key={index} fill={palette[index % palette.length]} />
            ))}
          </Bar>
        </RechartsBarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MultiLineChart(props: {
  data: MultiSeriesPoint[];
  series: Array<{ key: string; label: string; color?: string }>;
  height?: number;
}) {
  if (!props.data.length) return <p className="muted">No series data for this period.</p>;
  return (
    <div className="chart-frame" style={{ height: props.height ?? 260 }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={props.data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#edf0f3" vertical={false} />
          <XAxis dataKey="label" tick={{ fill: '#697386', fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fill: '#697386', fontSize: 11 }} axisLine={false} tickLine={false} width={42} />
          <Tooltip contentStyle={tipStyle} />
          <Legend />
          {props.series.map((item, index) => (
            <Line
              key={item.key}
              type="monotone"
              dataKey={item.key}
              name={item.label}
              stroke={item.color ?? palette[index % palette.length]}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4 }}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function BreakdownPieChart(props: {
  data: SeriesPoint[];
  height?: number;
  innerRadius?: number;
}) {
  if (!props.data.length) return <p className="muted">No breakdown data available.</p>;
  const total = props.data.reduce((sum, item) => sum + (Number(item.value) || 0), 0);
  return (
    <div className="chart-frame" style={{ height: props.height ?? 240 }}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={props.data}
            dataKey="value"
            nameKey="label"
            cx="50%"
            cy="50%"
            innerRadius={props.innerRadius ?? 58}
            outerRadius={86}
            paddingAngle={2}
          >
            {props.data.map((_, index) => (
              <Cell key={index} fill={palette[index % palette.length]} />
            ))}
          </Pie>
          <Tooltip contentStyle={tipStyle} />
          <Legend />
          <text x="50%" y="50%" textAnchor="middle" dominantBaseline="middle" className="chart-center-label">
            {total.toLocaleString()}
          </text>
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
