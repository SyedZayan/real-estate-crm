'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getAgencySession } from '@/lib/agencies/server';
import { agencyEntry, normalizeAgencyCode, type AgencyEntry } from '@/lib/agencies/onboarding';
import { agencyInput, agencySlug } from '@/lib/agencies/validation';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export type FormResult = { error?: string; message?: string; next?: string };

const codeInput = z.string().max(32).transform(normalizeAgencyCode).pipe(z.string().regex(/^[0-9A-F]{16}$/));

function suggestSlug(name: string) {
  const base = name.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 54).replace(/-+$/g, '');
  return base.length >= 3 ? base : 'agency-' + crypto.randomUUID().slice(0, 8);
}

export async function authenticateAgencyAccount(entry: AgencyEntry, _: FormResult, form: FormData): Promise<FormResult> {
  const mode = agencyEntry(entry);
  const registering = mode !== 'signin' && form.get('intent') === 'register';
  const input = z.object({
    email: z.string().trim().max(254).pipe(z.email()),
    password: z.string().min(registering ? 12 : 1).max(1024),
  }).safeParse({ email: form.get('email'), password: form.get('password') });
  if (!input.success) return { error: registering ? 'Enter a valid email and a password of at least 12 characters.' : 'Enter your email and password.' };

  const supabase = await createServerSupabaseClient();
  if (!supabase) return { error: 'Sign-in is temporarily unavailable.' };

  if (registering) {
    const name = z.string().trim().min(2).max(120).safeParse(form.get('full_name'));
    const phone = z.string().trim().max(40).safeParse(form.get('phone'));
    if (!name.success || !phone.success) return { error: 'Check your name and phone number.' };
    const profile = { full_name: name.data, phone: phone.data };
    let metadata;
    if (mode === 'join') {
      const code = codeInput.safeParse(form.get('code'));
      if (!code.success) return { error: 'Enter the agency code from your administrator.' };
      const match = await supabase.rpc('agency_code_is_valid', { p_code: code.data });
      if (match.error) return { error: 'Could not check the agency code. Try again.' };
      if (match.data !== true) return { error: 'Agency code not found. Check it with your administrator.' };
      metadata = { ...profile, agency_join_code: code.data };
    } else {
      const agency = z.string().trim().min(2).max(100).safeParse(form.get('agency_name'));
      if (!agency.success) return { error: 'Enter your agency name.' };
      metadata = { ...profile, agency_owner_name: agency.data };
    }
    const { error } = await supabase.auth.signUp({ ...input.data, options: { data: metadata } });
    if (error) return { error: 'Could not create the account. Try again or sign in if you already have an account.' };
    return { message: 'Check your email to verify your account, then sign in.' };
  }

  const { data, error } = await supabase.auth.signInWithPassword(input.data);
  if (error || !data.user) return { error: 'Could not sign in. Check your credentials and verify your email.' };

  const agency = z.string().trim().min(2).max(100).safeParse(data.user.user_metadata?.agency_owner_name);
  if (agency.success) {
    const slug = suggestSlug(agency.data);
    let registration = await supabase.rpc('complete_agency_owner_registration', { p_slug: slug });
    if (registration.error?.code === '23505') {
      registration = await supabase.rpc('complete_agency_owner_registration', { p_slug: slug + '-' + crypto.randomUUID().slice(0, 8) });
    }
    const registered = agencySlug.safeParse(registration.data);
    if (registration.error || !registered.success) {
      console.error('Owner registration failed', { code: registration.error?.code });
      return { next: '/agencies?mode=register' };
    }
    await supabase.auth.updateUser({ data: { agency_owner_name: null } });
    return { next: '/agency/' + registered.data + '?welcome=1' };
  }

  const code = codeInput.safeParse(data.user.user_metadata?.agency_join_code);
  if (code.success) {
    const request = await supabase.rpc('request_agency_access', { p_code: code.data });
    if (request.error) return { next: '/agencies?mode=join' };
    await supabase.auth.updateUser({ data: { agency_join_code: null } });
  }
  return { next: '/agencies' };
}

export async function signOutAgencyAccount(): Promise<FormResult> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return { error: 'Sign-out is temporarily unavailable.' };
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error && error.name !== 'AuthSessionMissingError') return { error: 'Could not sign out. Try again.' };
  redirect('/login');
}

export async function createAgency(_: FormResult, form: FormData): Promise<FormResult> {
  const session = await getAgencySession();
  if (session.status !== 'signed-in') return { error: 'Sign in to create an agency.' };

  const name = z.string().trim().min(2).max(100).safeParse(form.get('name'));
  if (!name.success) return { error: 'Enter your agency name.' };
  let slug = suggestSlug(name.data);
  const input = agencyInput.safeParse({ name: name.data, slug });
  if (!input.success) return { error: 'Enter a valid agency name.' };

  let { error } = await session.supabase.rpc('create_agency', { p_name: input.data.name, p_slug: slug });
  if (error?.code === '23505') {
    slug += '-' + crypto.randomUUID().slice(0, 8);
    ({ error } = await session.supabase.rpc('create_agency', { p_name: input.data.name, p_slug: slug }));
  }
  if (error) {
    if (error.code === '23505') return { error: 'That agency URL is already in use.' };
    if (error.code === '42501') return { error: 'Verify your email to create an agency.' };
    console.error('Agency creation failed', { code: error.code });
    return { error: 'Could not create the agency.' };
  }

  redirect(`/agency/${slug}`);
}

export async function requestAgencyAccess(_: FormResult, form: FormData): Promise<FormResult> {
  const session = await getAgencySession();
  if (session.status !== 'signed-in') return { error: 'Sign in to request access.' };
  const code = codeInput.safeParse(form.get('code'));
  if (!code.success) return { error: 'Enter the agency code from your administrator.' };
  const { data, error } = await session.supabase.rpc('request_agency_access', { p_code: code.data });
  if (error?.code === '22023') return { error: 'Agency code not found.' };
  if (error?.code === '42501') return { error: 'Verify your email before requesting access.' };
  if (error) return { error: 'Could not send the request. Try again.' };
  if (data === 'existing') return { message: 'Your account is already linked to this agency. Contact the administrator about access.' };
  revalidatePath('/agencies');
  redirect('/agencies');
}
