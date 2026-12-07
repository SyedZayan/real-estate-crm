export type AgencyEntry = 'signin' | 'register' | 'join';

export function agencyEntry(value: unknown): AgencyEntry {
  if (value === 'register' || value === 'join') return value;
  return 'signin';
}
