import Link from 'next/link';
import { z } from 'zod';
import { BookmarkCheck, Plus, Search } from 'lucide-react';
import { PropertyUnitCard } from '@/components/properties/PropertyUnitCard';
import { bookedProperties, type AgencyProperty } from '@/lib/agencies/property-workspace';
import { agencyWorkspace } from '@/lib/agencies/server';
import { PropertyEditor } from './PropertyForms';

const pageSize = 24;

export default async function PropertiesPage({ params, searchParams }: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string; q?: string; buyerId?: string }>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const workspace = await agencyWorkspace(slug);
  const { supabase, agencyId, isAdmin } = workspace;
  const page = /^\d{1,5}$/.test(query.page ?? '') ? Math.max(1, Number(query.page)) : 1;
  const search = typeof query.q === 'string' ? query.q.trim().slice(0, 120) : '';
  const buyerId = z.uuid().safeParse(query.buyerId).data;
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
  const pageLink = (n: number) => path + '?' + new URLSearchParams({ page: String(n), ...(search ? { q: search } : {}), ...(buyerId ? { buyerId } : {}) });

  return (
    <div className="space-y-5 sm:space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight sm:text-2xl">Property Inventory</h2>
        <p className="mt-1 text-sm text-muted-foreground">{buyerId ? 'Choose an available property for this lead.' : 'Manage listings, availability, and bookings.'}</p>
      </div>
      {isAdmin && <details className="max-w-md space-y-4 rounded-2xl border bg-card p-4">
        <summary className="cursor-pointer text-sm font-semibold"><Plus className="mr-1 inline size-4" /> Add Property</summary>
        <PropertyEditor slug={slug} />
      </details>}
      <form action={path} className="flex flex-wrap items-center gap-2 rounded-2xl border border-border/70 bg-card p-3 shadow-2xs">
        {buyerId && <input type="hidden" name="buyerId" value={buyerId} />}
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Property name</span>
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input type="search" name="q" defaultValue={search} maxLength={120} placeholder="Search property names…" className="h-9 w-full rounded-full border bg-muted/30 pl-9 pr-3 text-sm" />
        </label>
        <button className="rounded-md border px-3 py-2 text-sm" type="submit">Search</button>
      </form>
      {visible.length === 0 && <p className="text-sm text-muted-foreground">{search ? 'No properties match your search.' : 'No properties to show.'}</p>}
      {visible.length > 0 && <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
        {visible.map((property) => {
          const isBooked = booked.has(property.id);
          return <PropertyUnitCard key={property.id} name={property.name} location={property.address}
            price={new Intl.NumberFormat('en', { style: 'currency', currency: property.currency }).format(property.asking_price)} booked={isBooked}
            action={<Link href={path + '/' + property.id + (buyerId && !isBooked ? `?buyerId=${buyerId}` : '')}
              className="flex h-7 items-center gap-1 whitespace-nowrap rounded-md border px-2.5 text-xs font-medium text-primary hover:bg-muted">
              {!isBooked && <BookmarkCheck className="size-3" />}{buyerId && !isBooked ? 'Book' : 'View details'}
            </Link>} />;
        })}
      </div>}
      {(page > 1 || data.length > pageSize) && <nav aria-label="Property pages" className="flex gap-4 text-sm text-primary">
        {page > 1 && <Link href={pageLink(page - 1)}>Previous</Link>}
        {data.length > pageSize && <Link href={pageLink(page + 1)}>Next</Link>}
      </nav>}
    </div>
  );
}
