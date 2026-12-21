export type Plan = {
  name: string;
  price: number;
  seats: number;
  branches: number;
  units: number;
  storage_mb: number;
  ai: number;
  analytics: boolean;
  branding: boolean;
};
export type Usage = {
  offices: number;
  seats: number;
  active: number;
  units: number;
  bytes: number;
};
export type Invoice = {
  id: number;
  hq: string;
  tier: string;
  status: string;
  amount: number;
  reference: string | null;
  issued: string;
  paid: string | null;
};
export type Account = {
  hq: string;
  company: string;
  created: string;
  phase: string;
  state: string;
  tier: string;
  ends: string | null;
  grace_days: number;
  price: number;
  calls: number;
  suspended: boolean;
};
export const money = (v: number) => 'PKR ' + v.toLocaleString('en-US');
export const date = (v: string | null) =>
  v
    ? new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : 'No expiry';
export const panel = 'min-w-0 rounded-2xl border bg-card p-5 shadow-sm';
export const select = 'rounded-xl border bg-background p-2 text-sm w-full min-w-0';
export const pill = (s: string) =>
  'inline-flex rounded-full px-2.5 py-1 text-xs font-medium capitalize ' +
  (['active', 'paid', 'legacy'].includes(s)
    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
    : ['suspended', 'expired', 'void'].includes(s)
      ? 'bg-red-500/10 text-destructive'
      : 'bg-amber-500/10 text-amber-700 dark:text-amber-300');
