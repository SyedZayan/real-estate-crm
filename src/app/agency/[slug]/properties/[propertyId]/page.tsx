import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { bookedProperties, type AgencyProperty } from '@/lib/agencies/property-workspace';
import { agencyWorkspace } from '@/lib/agencies/server';
import { BookingCancellation, BuyerAndBookingForms, PropertyEditor, PropertyRemoval } from '../PropertyForms';
import { PropertyMediaUpload } from '../PropertyMedia';

export default async function PropertyPage({ params, searchParams }: {
  params: Promise<{ slug: string; propertyId: string }>;
  searchParams: Promise<{ buyer?: string; buyerId?: string }>;
}) {
  const { slug, propertyId } = await params;
  if (!z.uuid().safeParse(propertyId).success) notFound();
  const workspace = await agencyWorkspace(slug);
  const { supabase, agencyId, isAdmin } = workspace;
  const path = '/agency/' + slug + '/properties';
  const { data: property, error } = await supabase.from('agency_properties')
    .select('id, name, address, details, asking_price, currency, version')
    .eq('agency_id', agencyId).eq('id', propertyId).maybeSingle<AgencyProperty>();
  if (error) throw new Error('Could not load the property');
  if (!property) notFound();

  const folder = agencyId + '/' + propertyId;
  const storage = supabase.storage.from('property-media');
  const [status, files] = await Promise.all([
    bookedProperties(workspace, [propertyId]),
    storage.list(folder, { limit: 60, sortBy: { column: 'created_at', order: 'desc' } }),
  ]);
  const booked = status.has(propertyId);
  const query = await searchParams;
  const buyerQuery = query.buyer;
  const preferredId = z.uuid().safeParse(query.buyerId).data;
  const buyerSearch = typeof buyerQuery === 'string' ? buyerQuery.trim().slice(0, 120) : '';
  const buyerList = supabase.from('agency_leads').select('id, name, phone').eq('agency_id', agencyId).order('name').limit(50);
  if (buyerSearch) buyerList.ilike('name', '%' + buyerSearch.replace(/[\\%_]/g, '\\$&') + '%');

  const [gallery, buyers, booking, preferred] = await Promise.all([
    files.data?.length ? storage.createSignedUrls(files.data.map(({ name }) => folder + '/' + name), 300) : null,
    !booked ? buyerList.returns<{ id: string; name: string; phone: string }[]>() : null,
    booked ? supabase.from('agency_bookings').select('id, deposit, currency')
      .eq('agency_id', agencyId).eq('property_id', propertyId).is('cancelled_at', null).maybeSingle<{ id: string; deposit: number; currency: string }>() : null,
    !booked && preferredId ? supabase.from('agency_leads').select('id, name, phone').eq('agency_id', agencyId)
      .eq('id', preferredId).maybeSingle<{ id: string; name: string; phone: string }>() : null,
  ]);
  const selected = preferred?.data;
  const visibleBuyers = buyers?.data ?? [];
  const bookingBuyers = selected && !visibleBuyers.some((buyer) => buyer.id === selected.id) ? [selected, ...visibleBuyers] : visibleBuyers;

  return (
    <div className="space-y-6">
      <Link className="text-sm text-primary hover:underline" href={path}>Back to properties</Link>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">{property.name}</h1>
        <p className="text-sm text-muted-foreground">{property.address}</p>
        <p>{new Intl.NumberFormat('en', { style: 'currency', currency: property.currency }).format(property.asking_price)} · {booked ? 'Booked' : 'Available'}</p>
        {property.details && <p className="whitespace-pre-line pt-2 text-sm">{property.details}</p>}
      </header>
      <section className="space-y-4 rounded-lg border bg-card p-4">
        <h2 className="font-semibold">{booked ? 'Booking' : 'Book this property'}</h2>
        {(buyers?.error || booking?.error) && <p role="alert">Booking details could not be loaded. Refresh to try again.</p>}
        {booked && <p className="text-sm">This property is booked.</p>}
        {booking?.data && <p className="text-sm">Deposit recorded: {new Intl.NumberFormat('en', { style: 'currency', currency: booking.data.currency }).format(booking.data.deposit)}</p>}
        {isAdmin && booking?.data && <BookingCancellation slug={slug} propertyId={propertyId} bookingId={booking.data.id} />}
        {!booked && buyers?.data && <>
          <form action={path + '/' + propertyId} className="flex flex-wrap items-end gap-2">
            {selected && <input type="hidden" name="buyerId" value={selected.id} />}
            <label className="grid gap-1 text-sm">Find a buyer
              <input type="search" name="buyer" defaultValue={buyerSearch} maxLength={120} className="rounded-md border px-3 py-2" />
            </label>
            <button type="submit" className="rounded-md border px-3 py-2 text-sm">Search</button>
          </form>
          {buyerSearch && buyers.data.length === 0 && <p className="text-sm text-muted-foreground">No buyers match your search.</p>}
          <BuyerAndBookingForms key={selected?.id} slug={slug} property={property} buyers={bookingBuyers} preferredBuyerId={selected?.id} />
        </>}
      </section>
      <section className="space-y-4 rounded-lg border bg-card p-4">
        <h2 className="font-semibold">Photos and videos</h2>
        {(files.error || gallery?.error || gallery?.data?.some((file) => file.error)) && <p role="alert">Some files could not be loaded. Refresh to try again.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          {gallery?.data?.map((file, index) => file.signedUrl && (
            <div key={file.path}>
              {/\.(mp4|webm)$/.test(file.path ?? '') ? (
                <video controls preload="metadata" src={file.signedUrl} aria-label={'Property video ' + (index + 1)} className="w-full rounded-md" />
              ) : (
                // Signed storage links are short-lived and must be served directly.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={file.signedUrl} loading="lazy" alt={property.name + ' photo ' + (index + 1)} className="w-full rounded-md" />
              )}
            </div>
          ))}
        </div>
        {isAdmin && <PropertyMediaUpload folder={folder} />}
        {!isAdmin && !files.error && !files.data?.length && <p className="text-sm text-muted-foreground">No photos or videos yet.</p>}
      </section>
      {isAdmin && <>
        <details className="space-y-4 rounded-lg border bg-card p-4">
          <summary className="cursor-pointer font-medium">Edit property</summary>
          <PropertyEditor slug={slug} property={property} />
        </details>
        {!booked && <details className="space-y-4 rounded-lg border bg-card p-4">
          <summary className="cursor-pointer font-medium text-destructive">Remove property</summary>
          <PropertyRemoval slug={slug} propertyId={propertyId} />
        </details>}
      </>}
    </div>
  );
}
