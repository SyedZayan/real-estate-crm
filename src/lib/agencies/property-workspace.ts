import { z } from 'zod';
import type { agencyWorkspace } from './server';

export const propertyCurrencies = ['PKR', 'USD', 'AED', 'GBP', 'EUR'] as const;

export async function bookedProperties(
  { supabase, agencyId }: Awaited<ReturnType<typeof agencyWorkspace>>,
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
