'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { FormResult } from '@/app/agencies/actions';
import { propertyCurrencies } from '@/lib/agencies/property-workspace';
import { agencyWorkspace } from '@/lib/agencies/server';

type Context = { slug: string; propertyId?: string; version?: number };
const amount = z.string().trim().regex(/^\d{1,12}(\.\d{1,2})?$/).transform(Number);

function propertyPath(context: Context) {
  const path = '/agency/' + context.slug + '/properties';
  return context.propertyId ? path + '/' + context.propertyId : path;
}

function mutationError(error: { code: string; message: string }, fallback: string): FormResult {
  if (error.code === '42501') return { error: 'You do not have access to make that change.' };
  if (error.code === '23505') return { error: 'This property already has a booking. Refresh to see its status.' };
  if (error.message === 'PROPERTY_BOOKED') return { error: 'Cancel the active booking before removing this property.' };
  if (error.message === 'PROPERTY_CHANGED' || error.message === 'BOOKING_CHANGED') {
    return { error: 'This record changed. Refresh the page and try again.' };
  }
  if (error.code === '23514') return { error: 'Check the values you entered and try again.' };
  console.error('Property action failed', { code: error.code });
  return { error: fallback };
}

export async function saveProperty(context: Context, _: FormResult, form: FormData): Promise<FormResult> {
  const { supabase, agencyId } = await agencyWorkspace(context.slug);
  const parsed = z.object({
    name: z.string().trim().min(1).max(120),
    address: z.string().trim().min(1).max(300),
    details: z.string().trim().max(4000),
    price: amount.pipe(z.number().positive()),
    currency: z.enum(propertyCurrencies),
  }).safeParse({ name: form.get('name'), address: form.get('address'), details: form.get('details'), price: form.get('price'), currency: form.get('currency') });

  if (!parsed.success) return { error: 'Enter a name, address and price.' };
  const input = parsed.data;
  const { data, error } = await supabase.rpc('save_agency_property', {
    p_agency: agencyId, p_property: context.propertyId ?? null, p_version: context.version ?? null,
    p_name: input.name, p_address: input.address, p_details: input.details, p_price: input.price, p_currency: input.currency,
  });
  if (error) return mutationError(error, 'Could not save the property.');
  const id = z.uuid().safeParse(data);
  if (!id.success) return { error: 'Could not open the saved property. Return to Properties.' };
  revalidatePath(propertyPath({ slug: context.slug }));
  if (!context.propertyId) redirect(propertyPath({ slug: context.slug, propertyId: id.data }));
  revalidatePath(propertyPath(context));
  return { message: 'Property saved.' };
}

export async function removeProperty(context: Required<Pick<Context, 'slug' | 'propertyId'>>, _: FormResult, form: FormData): Promise<FormResult> {
  const { supabase, agencyId } = await agencyWorkspace(context.slug);
  if (form.get('confirm') !== 'on') return { error: 'Confirm that you want to remove this property.' };
  const { error } = await supabase.rpc('remove_agency_property', { p_agency: agencyId, p_property: context.propertyId });
  if (error) return mutationError(error, 'Could not remove the property.');
  const path = propertyPath({ slug: context.slug });
  revalidatePath(path);
  redirect(path);
}

export async function addBuyer(context: Context, _: FormResult, form: FormData): Promise<FormResult> {
  const { supabase, agencyId } = await agencyWorkspace(context.slug);
  const input = z.object({ name: z.string().trim().min(1).max(120), phone: z.string().trim().min(1).max(40) })
    .safeParse({ name: form.get('name'), phone: form.get('phone') });
  if (!input.success) return { error: 'Enter the buyer’s name and phone number.' };

  const { error } = await supabase.rpc('add_agency_lead', { p_agency: agencyId, p_name: input.data.name, p_phone: input.data.phone });
  if (error) return mutationError(error, 'Could not add the buyer.');
  revalidatePath(propertyPath(context));
  return { message: 'Buyer added. Select them to make the booking.' };
}

export async function bookProperty(context: Required<Context>, _: FormResult, form: FormData): Promise<FormResult> {
  const { supabase, agencyId } = await agencyWorkspace(context.slug);
  const input = z.object({ lead: z.uuid(), deposit: amount }).safeParse({ lead: form.get('lead'), deposit: form.get('deposit') });
  if (!input.success) return { error: 'Choose a buyer and enter a valid deposit amount.' };

  const { error } = await supabase.rpc('book_agency_property', {
    p_agency: agencyId, p_property: context.propertyId, p_lead: input.data.lead, p_deposit: input.data.deposit, p_version: context.version,
  });
  if (error) return mutationError(error, 'Could not book the property.');
  revalidatePath(propertyPath({ slug: context.slug }));
  revalidatePath(propertyPath(context));
  return { message: 'Booking confirmed.' };
}

export async function cancelBooking(context: Required<Pick<Context, 'slug' | 'propertyId'>> & { bookingId: string }, _: FormResult, form: FormData): Promise<FormResult> {
  const { supabase, agencyId } = await agencyWorkspace(context.slug);
  if (form.get('confirm') !== 'on') return { error: 'Confirm that you want to cancel this booking.' };
  const { error } = await supabase.rpc('cancel_agency_booking', {
    p_agency: agencyId, p_property: context.propertyId, p_booking: context.bookingId,
  });
  if (error) return mutationError(error, 'Could not cancel the booking.');
  revalidatePath(propertyPath({ slug: context.slug }));
  revalidatePath(propertyPath(context));
  return { message: 'Booking cancelled. The property is available again.' };
}
