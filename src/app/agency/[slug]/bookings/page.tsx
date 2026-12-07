import Link from 'next/link';
import { agencyWorkspace } from '@/lib/agencies/server';

const dateLabel = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });

type BookingRow = {
  id: string; property_id: string; booked_at: string; cancelled_at: string | null; currency: string; deposit: number;
  lead: { name: string } | null; property: { name: string } | null;
};

export default async function AgencyBookingsPage({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string }>;
}) {
  const { slug } = await params;
  const { supabase, agencyId, isAdmin } = await agencyWorkspace(slug);
  const query = (await searchParams).page;
  const page = typeof query === 'string' && /^\d{1,5}$/.test(query) ? Math.max(1, Number(query)) : 1;
  const start = (page - 1) * 25;
  const base = '/agency/' + slug;
  const { data, error } = await supabase.from('agency_bookings')
    .select('id, property_id, booked_at, cancelled_at, currency, deposit, lead:agency_leads(name), property:agency_properties(name)')
    .eq('agency_id', agencyId).order('booked_at', { ascending: false }).order('id')
    .range(start, start + 25).overrideTypes<BookingRow[], { merge: false }>();

  return <main className="mx-auto w-full max-w-4xl space-y-6 px-5 py-8 lg:px-8">
    <h1 className="text-2xl font-semibold">{isAdmin ? 'Bookings' : 'My bookings'}</h1>
    {error ? <p role="alert">Could not load bookings. Refresh to try again.</p> : !data.length ? (
      <p className="text-sm text-muted-foreground">There are no bookings to show.</p>
    ) : <ul className="divide-y rounded-lg border bg-card">
      {data.slice(0, 25).map((booking) => <li key={booking.id} className="flex flex-wrap items-start justify-between gap-3 p-4 text-sm">
        <div>
          {booking.property
            ? <Link href={base + '/properties/' + booking.property_id} className="font-medium text-primary hover:underline">{booking.property.name}</Link>
            : <p className="font-medium">Removed property</p>}
          <p className="text-muted-foreground">{booking.lead?.name} · {dateLabel.format(new Date(booking.booked_at))}</p>
        </div>
        <div className="text-right">
          <p>{booking.cancelled_at ? 'Cancelled' : 'Confirmed'}</p>
          <p className="text-muted-foreground">Deposit: {new Intl.NumberFormat('en', { style: 'currency', currency: booking.currency }).format(booking.deposit)}</p>
        </div>
      </li>)}
    </ul>}
    {(page > 1 || (data?.length ?? 0) > 25) && <nav aria-label="Booking pages" className="flex gap-4 text-sm text-primary">
      {page > 1 && <Link href={base + '/bookings?page=' + (page - 1)}>Previous</Link>}
      {(data?.length ?? 0) > 25 && <Link href={base + '/bookings?page=' + (page + 1)}>Next</Link>}
    </nav>}
  </main>;
}
