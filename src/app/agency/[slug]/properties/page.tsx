import Link from 'next/link';
import { bookedProperties, type AgencyProperty } from '@/lib/agencies/property-workspace';
import { agencyWorkspace } from '@/lib/agencies/server';
import { PropertyEditor } from './PropertyForms';

const pageSize = 24;

export default async function PropertiesPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string; q?: string }>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const workspace = await agencyWorkspace(slug);
  const { supabase, agencyId, isAdmin } = workspace;
  const page = /^\d{1,5}$/.test(query.page ?? '') ? Math.max(1, Number(query.page)) : 1;
  const search = typeof query.q === 'string' ? query.q.trim().slice(0, 120) : '';
  const start = (page - 1) * pageSize;
  const path = '/agency/' + slug + '/properties';
  const properties = supabase.from('agency_properties').select('id, name, address, asking_price, currency')
    .eq('agency_id', agencyId).order('name').order('id').range(start, start + pageSize);
  if (search) properties.ilike('name', '%' + search.replace(/[\\%_]/g, '\\$&') + '%');

  const { data, error } = await properties.returns<Pick<AgencyProperty, 'id' | 'name' | 'address' | 'asking_price' | 'currency'>[]>();
  if (error) {
    console.error('Property list failed', { code: error.code });
    throw new Error('Could not load properties');
  }

  const visible = data.slice(0, pageSize);
  const booked = await bookedProperties(workspace, visible.map(({ id }) => id));
  const pageLink = (n: number) => path + '?' + new URLSearchParams({ page: String(n), ...(search ? { q: search } : {}) });

  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 px-5 py-10">
      <Link className="text-sm text-primary hover:underline" href={'/agency/' + slug}>Agency home</Link>
      <h1 className="text-2xl font-semibold">Properties</h1>
      {isAdmin && <details className="space-y-4 rounded-lg border bg-card p-4">
        <summary className="cursor-pointer font-medium">Add a property</summary>
        <PropertyEditor slug={slug} />
      </details>}
      <form action={path} className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm">Property name
          <input type="search" name="q" defaultValue={search} maxLength={120} className="rounded-md border bg-card px-3 py-2" />
        </label>
        <button className="rounded-md border px-3 py-2 text-sm" type="submit">Search</button>
      </form>
      {visible.length === 0 && <p className="text-sm text-muted-foreground">{search ? 'No properties match your search.' : 'No properties to show.'}</p>}
      {visible.length > 0 && <ul className="divide-y rounded-lg border bg-card">
        {visible.map((property) => (
          <li key={property.id}>
            <Link className="grid gap-2 p-4 hover:bg-muted focus-visible:bg-muted sm:grid-cols-[1fr_auto]" href={path + '/' + property.id}>
              <div><h2 className="font-medium">{property.name}</h2><p className="text-sm text-muted-foreground">{property.address}</p></div>
              <div className="text-sm sm:text-right"><p>{new Intl.NumberFormat('en', { style: 'currency', currency: property.currency }).format(property.asking_price)}</p>
                <p className="text-muted-foreground">{booked.has(property.id) ? 'Booked' : 'Available'}</p></div>
            </Link>
          </li>
        ))}
      </ul>}
      {(page > 1 || data.length > pageSize) && <nav aria-label="Property pages" className="flex gap-4 text-sm text-primary">
        {page > 1 && <Link href={pageLink(page - 1)}>Previous</Link>}
        {data.length > pageSize && <Link href={pageLink(page + 1)}>Next</Link>}
      </nav>}
    </main>
  );
}
