import type { LeadPriority } from '@/lib/types/crm';
const colors = {
  Hot: 'bg-rose-500/10 text-rose-700 dark:text-rose-300',
  Warm: 'bg-amber-500/10 text-amber-800 dark:text-amber-300',
  Cold: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
};
export function Priority({ value = 'Warm' }: { value?: LeadPriority }) {
  return (
    <span
      className={
        'inline-flex w-fit items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ' +
        colors[value]
      }
    >
      <span className="size-1.5 rounded-full bg-current" />
      {value}
    </span>
  );
}
