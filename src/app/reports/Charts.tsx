import { useState } from 'react';
import { panel } from '@/components/operations/queries';

export type Slice = { label: string; value: number; won?: number };
export type Point = {
  i: number;
  dt: string;
  leads: number;
  sales: number;
  volume: number;
  net: number;
  won: number;
};
export type Report = {
  series: Point[];
  stages: Slice[];
  inventory: Slice[];
  sources: Slice[];
  visits: Slice[];
  projects: Slice[];
  span: number;
};
export const measures = {
  volume: 'Booked value',
  net: 'Net collections',
  leads: 'New leads',
  sales: 'Bookings',
};
type Metric = keyof typeof measures;
const palette = ['#128295', '#6576b7', '#db9744', '#499d80', '#ad6c84', '#8394a5', '#8f72bf'];
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const date = (day: string) =>
  new Date(day + 'T00:00:00Z').toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
function ChartHeader({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="mb-5">
      <h2 className="font-semibold">{title}</h2>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}
function Line({
  points,
  metric,
  format,
  span,
  end,
}: {
  points: Point[];
  metric: Metric;
  format: (n: number) => string;
  span: number;
  end: string;
}) {
  const [active, focus] = useState(points.length - 1);
  const values = points.map((p) => p[metric]);
  const lo = Math.min(0, ...values),
    hi = Math.max(0, ...values),
    range = hi - lo || 1;
  const x = (i: number) => (points.length === 1 ? 50 : (100 * i) / (points.length - 1));
  const y = (v: number) => 100 - ((v - lo) * 100) / range;
  const path = points.map((p, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(p[metric])).join(' ');
  const ticks = Array.from(
    new Set(
      Array.from({ length: Math.min(points.length, 5) }, (_, i) =>
        Math.round((i * (points.length - 1)) / Math.min(Math.max(points.length - 1, 1), 4)),
      ),
    ),
  );
  const last = points[active + 1]
    ? new Date(Date.parse(points[active + 1].dt) - 86400000).toISOString().slice(0, 10)
    : end;
  return (
    <div>
      <div
        className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl bg-muted/60 px-4 py-2 text-sm"
        aria-live="polite"
      >
        <span>
          {date(points[active].dt)}
          {span > 1 && ' – ' + date(last)}
        </span>
        <strong>{format(values[active])}</strong>
      </div>
      <div className="relative mb-8 ml-14 mr-5 mt-7 h-48 sm:h-60">
        {[0, 25, 50, 75, 100].map((t) => (
          <div className="absolute w-full border-t border-dashed" key={t} style={{ top: t + '%' }}>
            <span className="absolute right-full mr-2 -translate-y-1/2 text-[10px] text-muted-foreground">
              {compact.format(lo + range * (1 - t / 100))}
            </span>
          </div>
        ))}
        <svg
          className="absolute inset-0 size-full overflow-visible text-primary"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="trendFill" x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".24" />
              <stop offset="1" stopColor="currentColor" stopOpacity=".02" />
            </linearGradient>
          </defs>
          <path
            d={path + ' L' + x(points.length - 1) + ' ' + y(0) + ' L' + x(0) + ' ' + y(0) + ' Z'}
            fill="url(#trendFill)"
          />
          <path
            d={path}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {ticks.map((i, j) => (
          <span
            key={i}
            className={
              'absolute top-full mt-2 -translate-x-1/2 whitespace-nowrap text-[10px] text-muted-foreground ' +
              (j % 2 && j !== ticks.length - 1 ? 'hidden sm:block' : '')
            }
            style={{ left: x(i) + '%' }}
          >
            {date(points[i].dt)}
          </span>
        ))}
        <div
          className="absolute top-0 h-full border-l border-primary/40"
          style={{ left: x(active) + '%' }}
        />
        <div
          className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-primary ring-2 ring-primary/25"
          style={{ left: x(active) + '%', top: y(values[active]) + '%' }}
        />
        <div
          role="slider"
          tabIndex={0}
          aria-label="Explore report dates"
          aria-valuemin={0}
          aria-valuemax={points.length - 1}
          aria-valuenow={active}
          aria-valuetext={date(points[active].dt) + ' ' + format(values[active])}
          className="absolute inset-0 cursor-crosshair touch-pan-y focus-visible:outline-primary"
          onKeyDown={(e) => {
            if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
              e.preventDefault();
              focus(
                e.key === 'Home'
                  ? 0
                  : e.key === 'End'
                    ? points.length - 1
                    : Math.max(
                        0,
                        Math.min(points.length - 1, active + (e.key === 'ArrowLeft' ? -1 : 1)),
                      ),
              );
            }
          }}
          onPointerMove={(e) => {
            const b = e.currentTarget.getBoundingClientRect();
            focus(
              Math.min(
                points.length - 1,
                Math.max(0, Math.round(((e.clientX - b.left) / b.width) * (points.length - 1))),
              ),
            );
          }}
          onClick={(e) => {
            const b = e.currentTarget.getBoundingClientRect();
            focus(
              Math.max(
                0,
                Math.min(
                  points.length - 1,
                  Math.round(((e.clientX - b.left) / b.width) * (points.length - 1)),
                ),
              ),
            );
          }}
        />
      </div>
    </div>
  );
}
function Ring({ data, title, detail }: { data: Slice[]; title: string; detail: string }) {
  const sum = data.reduce((n, s) => n + s.value, 0);
  const [index, set] = useState<number>();
  const selected = index === undefined ? undefined : data[index];
  const slices = data.map((s, i) => {
    const start = data.slice(0, i).reduce((n, d) => n + d.value, 0);
    return (
      palette[i % palette.length] +
      ' ' +
      (100 * start) / sum +
      '% ' +
      (100 * (start + s.value)) / sum +
      '%'
    );
  });
  return (
    <section className={panel}>
      <ChartHeader title={title} detail={detail} />
      {sum ? (
        <div className="flex flex-wrap items-center gap-6">
          <div
            className="mx-auto grid size-40 place-items-center rounded-full"
            style={{ background: 'conic-gradient(' + slices.join(',') + ')' }}
          >
            <div className="grid size-[118px] place-content-center rounded-full bg-card text-center">
              <strong className="text-2xl">{selected?.value ?? sum}</strong>
              <span className="text-xs text-muted-foreground">{selected?.label ?? 'Total'}</span>
            </div>
          </div>
          <div className="min-w-40 flex-1 space-y-1">
            {data.map((s, i) => (
              <button
                key={s.label}
                className="flex w-full items-center gap-2 rounded-lg p-2 text-left text-xs hover:bg-muted aria-pressed:bg-muted"
                aria-pressed={i === index}
                onClick={() => set(i === index ? undefined : i)}
              >
                <span
                  className="size-2.5 rounded-full"
                  style={{ background: palette[i % palette.length] }}
                />
                {s.label}
                <strong className="ml-auto">{s.value}</strong>
                <span className="w-10 text-right text-muted-foreground">
                  {Math.round((100 * s.value) / sum)}%
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <Empty />
      )}
    </section>
  );
}
function Empty() {
  return (
    <p className="py-10 text-center text-sm text-muted-foreground">No records for this view.</p>
  );
}
function Bars({ data, title, detail }: { data: Slice[]; title: string; detail: string }) {
  const max = Math.max(...data.map((x) => x.value), 1);
  return (
    <section className={panel}>
      <ChartHeader title={title} detail={detail} />
      <div className="space-y-4">
        {data.map((s) => (
          <div key={s.label}>
            <div className="mb-1 flex flex-wrap justify-between gap-2 text-xs">
              <span>{s.label}</span>
              <strong>
                {s.won} / {s.value} · {Math.round((100 * (s.won || 0)) / s.value)}%
              </strong>
            </div>
            <div className="h-3 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary/25"
                style={{ width: (s.value * 100) / max + '%' }}
              >
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: ((s.won || 0) * 100) / s.value + '%' }}
                />
              </div>
            </div>
          </div>
        ))}
        {!data.length && <Empty />}
      </div>
    </section>
  );
}
export default function Charts({
  data,
  currency,
  end,
}: {
  data: Report;
  currency: string;
  end: string;
}) {
  const [metric, choose] = useState<Metric>('volume');
  const [previous, ...points] = data.series;
  const keys = Object.keys(measures) as Metric[];
  const total = (k: Metric | 'won') => points.reduce((n, p) => n + p[k], 0);
  const fmt = (k: Metric, n: number) =>
    k === 'leads' || k === 'sales'
      ? n.toLocaleString('en-US')
      : currency + ' ' + n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {keys.map((k) => {
          const value = total(k),
            old = previous[k],
            change = value - old;
          return (
            <button
              key={k}
              aria-pressed={metric === k}
              onClick={() => choose(k)}
              className={
                panel +
                ' text-left transition-colors hover:border-primary/50 aria-pressed:border-primary aria-pressed:ring-1 aria-pressed:ring-primary'
              }
            >
              <span className="text-xs text-muted-foreground">{measures[k]}</span>
              <strong className="my-2 block text-lg tracking-tight [overflow-wrap:anywhere]">
                {fmt(k, value)}
              </strong>
              <span
                className={
                  'text-xs ' +
                  (change > 0
                    ? 'text-emerald-700 dark:text-emerald-300'
                    : change < 0
                      ? 'text-destructive'
                      : 'text-muted-foreground')
                }
              >
                {old !== 0
                  ? (change > 0 ? '+' : '') +
                    ((100 * change) / Math.abs(old)).toFixed(1) +
                    '% vs prior period'
                  : 'Prior period · 0'}
              </span>
            </button>
          );
        })}
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <section className={panel}>
          <ChartHeader
            title={measures[metric]}
            detail={
              (data.span === 1 ? 'Daily' : data.span + '-day totals') +
              ' · Select a metric above and explore dates on the chart'
            }
          />
          <Line
            points={points}
            metric={metric}
            span={data.span}
            format={(v) => fmt(metric, v)}
            end={end}
          />
        </section>
        <Ring
          data={data.stages}
          title="Pipeline mix"
          detail={
            total('leads')
              ? total('won') +
                ' of ' +
                total('leads') +
                ' new leads booked · ' +
                ((total('won') * 100) / total('leads')).toFixed(1) +
                '% conversion'
              : 'Current stage of new leads'
          }
        />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Bars
          title="Lead source conversion"
          detail="Booked leads / new leads by source"
          data={data.sources}
        />
        <Ring title="Site visits" detail="Visit status by scheduled date" data={data.visits} />
        <Bars
          title="Project occupancy"
          detail="Booked units / total units · 10 largest projects now"
          data={data.projects}
        />
        <Ring
          title="Inventory availability"
          detail="Current unit status across accessible projects"
          data={data.inventory}
        />
      </div>
      <details className={panel}>
        <summary className="cursor-pointer text-sm font-semibold">View trend data</summary>
        <div className="mt-4 grid gap-2">
          {points.map((p) => (
            <div key={p.dt} className="grid gap-2 border-t py-2 text-xs sm:grid-cols-5">
              <strong>{p.dt}</strong>
              {keys.map((k) => (
                <span key={k}>
                  {measures[k]} · {fmt(k, p[k])}
                </span>
              ))}
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
