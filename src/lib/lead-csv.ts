import type { LeadSource } from './types/crm';

export const leadSources: LeadSource[] = [
  'Website', 'Walk-in', 'Referral', 'Social Media', 'Real Estate Portal', 'Cold Call',
];
const sourceKey = (value: string) => value.toLowerCase().replace(/[\s_-]+/g, ' ');
const sourceNames = new Map(leadSources.map((name) => [sourceKey(name), name]));

const columns = [
  'first_name',
  'last_name',
  'phone',
  'email',
  'source',
  'budget_currency',
  'budget_min',
  'budget_max',
  'preferred_type',
  'desired_city',
  'locality',
] as const;
type CsvRow = Partial<Record<(typeof columns)[number], string | number | null>>;
export function downloadLeads(rows: CsvRow[]) {
  const quote = (v: unknown) => {
    const text = String(v ?? '');
    return '"' + (/^\s*[=+\-@]/.test(text) ? "'" : '') + text.replaceAll('"', '""') + '"';
  };
  const content = [
    columns.join(','),
    ...rows.map((row) => columns.map((k) => quote(row[k])).join(',')),
  ].join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(
    new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8' }),
  );
  link.download = rows.length ? 'nestcrm-leads.csv' : 'lead-template.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function parseLeads(raw: string, creator: string) {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') + '\n';
  const rows: string[][] = [];
  let fields: string[] = [],
    value = '',
    quoted = false,
    closed = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') value += c;
      else if (text[i + 1] === '"') {
        value += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (c === ',' || c === '\n') {
      fields.push(value.trim());
      value = '';
      closed = false;
      if (c === '\n') {
        if (fields.some(Boolean)) rows.push(fields);
        fields = [];
      }
    } else if (c === '"' && !value && !closed) quoted = true;
    else if (closed || c === '"') throw Error('Invalid CSV quoting.');
    else value += c;
  }
  if (quoted || rows.length < 2 || rows.length > 101)
    throw Error('Use a CSV with a header and 1–100 leads.');
  const keys = rows.shift()!.map((k) => k.toLowerCase());
  if (
    new Set(keys).size !== keys.length ||
    keys.some((k) => !columns.some((c) => c === k)) ||
    columns.slice(0, 3).some((k) => !keys.includes(k))
  )
    throw Error('Use the template headers. First name, last name and phone are required.');
  return rows.map((row, i) => {
    const r: Record<string, string> = Object.fromEntries(keys.map((k, n) => [k, row[n] ?? '']));
    const phone = r.phone.replace(/^'(?=\+)/, '');
    const source = sourceNames.get(sourceKey(r.source || 'Website')),
      currency = r.budget_currency?.toUpperCase() || 'PKR';
    const min = Number(r.budget_min || 0),
      max = Number(r.budget_max || 0);
    const issue = (field: string, message: string) => Error(`Row ${i + 2}, ${field} — ${message}`);
    if (row.length !== keys.length)
      throw issue('columns', `Expected ${keys.length} fields and found ${row.length}. Quote values containing commas.`);
    const long = row.findIndex((x) => x.length > 150);
    if (long !== -1) throw issue(keys[long], 'Use 150 characters or fewer.');
    if (!r.first_name || !r.last_name)
      throw issue(!r.first_name ? 'first_name' : 'last_name', 'A name is required.');
    if (!/^[+0-9() .-]+$/.test(phone) || !/^\d{7,15}$/.test(phone.replace(/\D/g, '')))
      throw issue('phone', 'Enter a phone number with 7–15 digits.');
    if (r.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email))
      throw issue('email', 'Enter a valid email address or leave it blank.');
    if (!source) throw issue('source', 'Choose one of ' + leadSources.join(', ') + '.');
    if (!/^[A-Z]{3}$/.test(currency)) throw issue('budget_currency', 'Use a three-letter code such as PKR.');
    if (!Number.isFinite(min) || min < 0) throw issue('budget_min', 'Enter a non-negative number.');
    if (!Number.isFinite(max) || max < 0) throw issue('budget_max', 'Enter a non-negative number.');
    if (max && max < min) throw issue('budget_max', 'The maximum must be at least the minimum.');
    return {
      first_name: r.first_name,
      last_name: r.last_name,
      phone,
      email: r.email || null,
      source,
      budget_currency: currency,
      budget_min: min,
      budget_max: max,
      preferred_type: r.preferred_type || null,
      desired_city: r.desired_city || null,
      locality: r.locality || null,
      stage: 'New',
      assigned_to: 'Round robin',
      created_by: creator,
    };
  });
}
