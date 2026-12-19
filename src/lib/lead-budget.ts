import type { Lead } from './types/crm';
export function formatLeadBudget(
  { budget_currency: currency = 'USD', budget_min: min, budget_max: max }: Lead,
  compact = false,
) {
  const amount = (value: number) =>
    (currency === 'USD' ? '$' : currency + ' ') +
    value.toLocaleString('en-US', {
      notation: compact ? 'compact' : 'standard',
      maximumFractionDigits: compact ? 1 : 2,
    });
  if (!min && !max) return 'Not specified';
  if (!max) return 'From ' + amount(min);
  if (!min) return 'Up to ' + amount(max);
  return amount(min) + ' – ' + amount(max);
}
