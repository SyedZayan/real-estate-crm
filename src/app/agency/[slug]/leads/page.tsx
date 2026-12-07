import Link from 'next/link';
import { z } from 'zod';
import { pipelineStages, type AgencyLead } from '@/lib/agencies/leads';
import { agencyWorkspace } from '@/lib/agencies/server';
import { NewLeadForm } from './LeadForms';

const pageSize = 25;

export default async function LeadsPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ q?: string; stage?: string; page?: string }>;
}) {
  const { slug } = await params;
  const { supabase, agencyId, isAdmin } = await agencyWorkspace(slug);
  const query = await searchParams;
  const search = typeof query.q === 'string' ? query.q.trim().slice(0, 120) : '';
  const stage = z.enum(pipelineStages).safeParse(query.stage).data;
  const page = /^\d{1,5}$/.test(query.page ?? '') ? Math.max(1, Number(query.page)) : 1;
  const start = (page - 1) * pageSize;
  const path = '/agency/' + slug + '/leads';
  const leads = supabase.from('agency_lead_pipeline').select('id, name, phone, stage', { count: 'exact' })
    .eq('agency_id', agencyId).order('name').order('id').range(start, start + pageSize - 1);
  if (search) leads.ilike('name', '%' + search.replace(/[\\%_]/g, '\\$&') + '%');
  if (stage) leads.eq('stage', stage);

  const { data, error, count } = await leads.returns<Pick<AgencyLead, 'id' | 'name' | 'phone' | 'stage'>[]>();
  if (error) {
    console.error('Lead search failed', { code: error.code });
    throw new Error('Could not load leads');
  }

  const pageLink = (pageNumber: number) => path + '?' + new URLSearchParams({
    page: String(pageNumber), ...(search ? { q: search } : {}), ...(stage ? { stage } : {}),
  });
  const total = count ?? 0;

  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 px-5 py-10">
      <Link href={'/agency/' + slug} className="text-sm text-primary hover:underline">Agency home</Link>
      <h1 className="text-2xl font-semibold">{isAdmin ? 'Leads' : 'My leads'}</h1>
      <details className="max-w-md space-y-4 rounded-lg border bg-card p-4">
        <summary className="cursor-pointer font-medium">Add a lead</summary>
        <NewLeadForm slug={slug} />
      </details>
      <form action={path} className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">Name
          <input type="search" name="q" defaultValue={search} maxLength={120} className="rounded-md border bg-card px-3 py-2" />
        </label>
        <label className="grid gap-1 text-sm">Stage
          <select name="stage" defaultValue={stage ?? ''} className="rounded-md border bg-card px-3 py-2">
            <option value="">All stages</option>
            {pipelineStages.map((option) => <option key={option}>{option}</option>)}
          </select>
        </label>
        <button type="submit" className="rounded-md border px-3 py-2 text-sm">Search</button>
      </form>
      <p className="text-sm text-muted-foreground">{total === 1 ? '1 lead' : total + ' leads'}</p>
      {data.length > 0 && <ul className="divide-y rounded-lg border bg-card">
        {data.map((lead) => <li key={lead.id}>
          <Link href={path + '/' + lead.id} className="flex flex-wrap items-center justify-between gap-2 p-4 hover:bg-muted focus-visible:bg-muted">
            <div><p className="font-medium">{lead.name}</p><p className="text-sm text-muted-foreground">{lead.phone}</p></div>
            <span className="text-sm">{lead.stage}</span>
          </Link>
        </li>)}
      </ul>}
      {(page > 1 || page * pageSize < total) && <nav aria-label="Lead pages" className="flex gap-4 text-sm text-primary">
        {page > 1 && <Link href={pageLink(page - 1)}>Previous</Link>}
        {page * pageSize < total && <Link href={pageLink(page + 1)}>Next</Link>}
      </nav>}
    </main>
  );
}
