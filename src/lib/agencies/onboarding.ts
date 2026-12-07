export type AgencyEntry = 'signin' | 'register' | 'join';

export function agencyEntry(value: unknown): AgencyEntry {
  if (value === 'register' || value === 'join') return value;
  return 'signin';
}

export function normalizeAgencyCode(value: string) {
  return value.trim().toUpperCase().replace(/[ -]/g, '');
}

export function formatAgencyCode(code: string) {
  return code.match(/.{4}/g)?.join('-') ?? code;
}
