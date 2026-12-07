import { notFound, redirect } from 'next/navigation';
import { z } from 'zod';
import { agencyMemberships, getAgencySession } from './server';
import { agencySlug } from './validation';

export async function propertyWorkspace(slug: string) {
  if (!agencySlug.safeParse(slug).success) notFound();
  const session = await getAgencySession();
  if (session.status === 'signed-out') redirect('/agencies');
  if (session.status === 'unavailable') throw new Error('Agency service is unavailable');

  const { data, error } = await agencyMemberships(session, slug);
  if (error) {
    console.error('Property workspace lookup failed', { code: error.code });
    throw new Error('Could not load the workspace');
  }

  const membership = data?.[0];
  if (!membership) notFound();
  return { supabase: session.supabase, agencyId: membership.agency.id, isAdmin: membership.role === 'admin' };
}

export const propertyCurrencies = ['PKR', 'USD', 'AED', 'GBP', 'EUR'] as const;

export async function bookedProperties(
  { supabase, agencyId }: Awaited<ReturnType<typeof propertyWorkspace>>,
  propertyIds: string[],
) {
  if (propertyIds.length === 0) return new Set<string>();
  const { data, error } = await supabase.rpc('agency_booked_properties', { p_agency: agencyId, p_properties: propertyIds });
  const bookings = z.array(z.object({ property_id: z.uuid() })).safeParse(data);
  if (error || !bookings.success) {
    console.error('Property availability lookup failed', { code: error?.code });
    throw new Error('Could not load property availability');
  }
  return new Set(bookings.data.map(({ property_id }) => property_id));
}

export interface AgencyProperty {
  id: string;
  name: string;
  address: string;
  details: string;
  asking_price: number;
  currency: (typeof propertyCurrencies)[number];
  version: number;
}
