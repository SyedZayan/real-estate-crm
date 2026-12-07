import Link from 'next/link';
import { Plus } from 'lucide-react';
import { z } from 'zod';
import { CrmBookingsTable } from '@/components/bookings/CrmBookingsTable';
import { agencyWorkspace } from '@/lib/agencies/server';

const dateLabel = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });
const teamRows = z.array(z.object({ user_id: z.uuid(), email: z.string() }));

type BookingRow = {
  id: string; property_id: string; booked_by: string; booked_at: string; cancelled_at: string | null;
  currency: string; deposit: number; asking_price: number;
  lead: { id: string; name: string; phone: string } | null;
  property: { name: string; address: string } | null;
};

export default async function AgencyBookingsPage({ params, searchParams }: {
  params: Promise<{ slug: string }>; searchParams: Promise<{ page?: string }>;
}) {
  const { slug } = await params;
  const { supabase, agencyId, isAdmin, user } = await agencyWorkspace(slug);
  const query = (await searchParams).page;
  const page = typeof query === 'string' && /^\d{1,5}$/.test(query) ? Math.max(1, Number(query)) : 1;
  const start = (page - 1) * 25;
  const base = '/agency/' + slug;
  const [bookings, team] = await Promise.all([
    supabase.from('agency_bookings')
      .select('id, property_id, booked_by, booked_at, cancelled_at, currency, deposit, asking_price, lead:agency_leads(id,name,phone), property:agency_properties(name,address)')
      .eq('agency_id', agencyId).order('booked_at', { ascending: false }).order('id')
      .range(start, start + 25).overrideTypes<BookingRow[], { merge: false }>(),
    isAdmin ? supabase.rpc('agency_team_members', { p_agency: agencyId }) : null,
  ]);
  const teamResult = teamRows.safeParse(team?.data);
  const names = new Map(teamResult.success ? teamResult.data.map((person) => [person.user_id, person.email]) : []);

  return <div className="space-y-5 sm:space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-bold tracking-tight sm:text-2xl">{isAdmin ? 'Bookings Log' : 'My Bookings'}</h2>
      <Link href={base + '/properties'} className="flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90">
        <Plus className="size-3.5" /> New Booking
      </Link>
    </div>
    {bookings.error ? <p role="alert">Could not load bookings. Refresh to try again.</p> : (
      <CrmBookingsTable bookings={bookings.data.slice(0, 25).map((booking) => {
        const currency = new Intl.NumberFormat('en', { style: 'currency', currency: booking.currency });
        return {
          id: booking.id, reference: '#BK-' + booking.id.slice(0, 8), date: dateLabel.format(new Date(booking.booked_at)),
          status: booking.cancelled_at ? 'Cancelled' : 'Confirmed',
          lead: booking.lead ? { href: base + '/leads/' + booking.lead.id, name: booking.lead.name, phone: booking.lead.phone } : undefined,
          property: booking.property?.name ?? 'Removed property',
          propertyHref: booking.property ? base + '/properties/' + booking.property_id : undefined,
          location: booking.property?.address,
          price: currency.format(booking.asking_price), deposit: currency.format(booking.deposit),
          agent: booking.booked_by === user.id ? user.full_name : names.get(booking.booked_by) ?? '—',
        };
      })} />
    )}
    {(page > 1 || (bookings.data?.length ?? 0) > 25) && <nav aria-label="Booking pages" className="flex gap-4 text-sm text-primary">
      {page > 1 && <Link href={base + '/bookings?page=' + (page - 1)}>Previous</Link>}
      {(bookings.data?.length ?? 0) > 25 && <Link href={base + '/bookings?page=' + (page + 1)}>Next</Link>}
    </nav>}
  </div>;
}
