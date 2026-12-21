'use client';
import { useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { Button } from '@/components/ui/button';
import { field, local, useRows } from '@/components/operations/queries';
import Charts, { type Report } from './Charts';

function exportReport(report: Report, start: string, end: string, currency: string) {
  const lines: (string | number)[][] = [
    ['NestCRM', start, end, currency],
    ['Period starting', 'Booked value', 'Net collections', 'New leads', 'Booked leads', 'Bookings'],
  ];
  for (const p of report.series)
    lines.push([p.i < 0 ? 'Previous period' : p.dt, p.volume, p.net, p.leads, p.won, p.sales]);
  for (const k of ['sources', 'stages', 'visits', 'inventory', 'projects'] as const) {
    lines.push([], [k, 'Count', 'Booked']);
    for (const item of report[k]) lines.push([item.label, item.value, item.won ?? '']);
  }
  const csv = lines
    .map((line) =>
      line
        .map((v) =>
          typeof v === 'number'
            ? v
            : '"' + (/^\s*[=+@-]/.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"',
        )
        .join(','),
    )
    .join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
  link.download = 'NestCRM-' + start + '-' + end + '-' + currency + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
function recent(days: number) {
  const d = new Date(),
    end = local(d).slice(0, 10);
  d.setDate(d.getDate() - days + 1);
  return { start: local(d).slice(0, 10), end };
}
export default function Reports() {
  const [range, setRange] = useState(() => recent(90)),
    [preset, setPreset] = useState('90'),
    [currency, choose] = useState('PKR'),
    [revision, reload] = useState(0);
  const { start, end } = range;
  const days = 1 + (Date.parse(end) - Date.parse(start)) / 86400000;
  const valid = days >= 1 && days <= 366;
  const key = [start, end, currency, revision].join('/');
  const rows = useRows<Report>(
    key,
    async (db) => {
      if (!valid) return { data: [], error: null };
      const r = await db.rpc('analytics', { start_on: start, end_on: end, code: currency });
      return { data: r.data ? [r.data] : null, error: r.error };
    },
    180,
  );
  const report = rows?.[0];
  return (
    <DashboardShell
      title="Reports & Analytics"
      subtitle="Explore sales, collections, lead conversion and inventory."
    >
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <select
          aria-label="Report period"
          className={field + ' sm:max-w-44'}
          value={preset}
          onChange={(e) => {
            setPreset(e.target.value);
            if (e.target.value !== 'custom') setRange(recent(Number(e.target.value)));
          }}
        >
          {[7, 30, 90, 180, 365].map((n) => (
            <option key={n} value={n}>
              Last {n} days
            </option>
          ))}
          <option value="custom">Custom range</option>
        </select>
        {preset === 'custom' ? (
          <>
            <input
              className={field + ' sm:max-w-44'}
              type="date"
              aria-label="Start date"
              value={start}
              onChange={(e) => setRange({ ...range, start: e.target.value })}
            />
            <input
              className={field + ' sm:max-w-44'}
              type="date"
              aria-label="End date"
              value={end}
              onChange={(e) => setRange({ ...range, end: e.target.value })}
            />
          </>
        ) : (
          <span className="text-xs text-muted-foreground">
            {start} – {end}
          </span>
        )}
        <select
          className={field + ' sm:ml-auto sm:max-w-32'}
          aria-label="Money currency"
          value={currency}
          onChange={(e) => choose(e.target.value)}
        >
          {['PKR', 'USD', 'AED', 'GBP', 'EUR'].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <Button aria-label="Refresh reports" variant="outline" onClick={() => reload((n) => n + 1)}>
          <RefreshCw />
        </Button>
        <Button
          disabled={!report}
          onClick={() => report && exportReport(report, start, end, currency)}
        >
          <Download />
          Export CSV
        </Button>
      </div>
      <p className="mb-5 text-xs leading-5 text-muted-foreground">
        Compared with the preceding {valid ? days : '—'} days. Currency applies to sales and
        collections. Net collections include credited tokens and receipts less refunds. Inventory is
        a live snapshot.
      </p>
      {!valid ? (
        <p role="alert">Choose a date range of 1 to 366 days.</p>
      ) : rows === null ? (
        <p role="alert">Reports unavailable. Check access and refresh.</p>
      ) : !report ? (
        <div className="h-80 animate-pulse rounded-xl bg-muted p-5" role="status">
          Loading reports…
        </div>
      ) : (
        <Charts key={key} data={report} currency={currency} end={end} />
      )}
    </DashboardShell>
  );
}
