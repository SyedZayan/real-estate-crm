'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getAgencySession } from '@/lib/agencies/server';
import { agencyEntry, type AgencyEntry } from '@/lib/agencies/onboarding';
import { agencyInput, agencySlug } from '@/lib/agencies/validation';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export type FormResult = { error?: string; message?: string; code?: string };

export async function authenticateAgencyAccount(entry: AgencyEntry, _: FormResult, form: FormData): Promise<FormResult> {
  const mode = agencyEntry(entry);
  const registering = mode !== 'signin' && form.get('intent') === 'register';
  const input = z.object({
    email: z.string().trim().max(254).pipe(z.email()),
    password: z.string().min(registering ? 12 : 1).max(1024),
  }).safeParse({ email: form.get('email'), password: form.get('password') });
  if (!input.success) return { error: registering ? 'Enter a valid email and a password of at least 12 characters.' : 'Enter your email and password.' };

  const supabase = await createServerSupabaseClient();
  if (!supabase) return { error: 'Agency sign-in is temporarily unavailable.' };

  if (registering) {
    if (mode === 'join') {
      const code = z.string().trim().pipe(z.uuid()).safeParse(form.get('code'));
      if (!code.success) return { error: 'Enter the invitation code from your agency.' };
      const invitation = await supabase.rpc('agency_invitation_matches', { p_token: code.data, p_email: input.data.email });
      if (invitation.error) {
        console.error('Agency invitation check failed', { code: invitation.error.code });
        return { error: 'Could not check the invitation. Try again.' };
      }
      if (invitation.data !== true) return { error: 'This code does not match your email or is no longer valid.' };
    }
    const { error } = await supabase.auth.signUp(input.data);
    if (error) return { error: 'Could not create the account. Try again later or sign in if you already have an account.' };
    return { message: 'Check your email to confirm your account, then sign in here.' };
  }

  const { error } = await supabase.auth.signInWithPassword(input.data);
  if (error) return { error: 'Could not sign in. Check your credentials and confirm your email.' };
  redirect(mode === 'signin' ? '/agencies' : `/agencies?mode=${mode}`);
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
  const base = name.data.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 54).replace(/-+$/g, '');
  let slug = base.length >= 3 ? base : 'agency-' + crypto.randomUUID().slice(0, 8);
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

export async function inviteSalesRep(agencyId: string, _: FormResult, form: FormData): Promise<FormResult> {
  const session = await getAgencySession();
  if (session.status !== 'signed-in') return { error: 'Sign in to invite a salesperson.' };

  const email = z.string().trim().max(254).pipe(z.email()).safeParse(form.get('email'));
  if (!email.success) return { error: 'Enter a valid email address.' };

  const { data, error } = await session.supabase.rpc('invite_agency_sales_rep', { p_agency_id: agencyId, p_email: email.data });
  if (error) {
    if (error.code === '42501') return { error: 'An agency administrator must create the invitation.' };
    console.error('Agency invitation failed', { code: error.code });
    return { error: 'Could not create the invitation.' };
  }

  const code = z.uuid().safeParse(data);
  if (!code.success) return { error: 'Could not read the invitation code.' };
  return { code: code.data };
}

export async function acceptAgencyInvitation(_: FormResult, form: FormData): Promise<FormResult> {
  const session = await getAgencySession();
  if (session.status !== 'signed-in') return { error: 'Sign in with the email address on the invitation.' };

  const code = z.string().trim().pipe(z.uuid()).safeParse(form.get('code'));
  if (!code.success) return { error: 'Enter a valid invitation code.' };

  const { data, error } = await session.supabase.rpc('accept_agency_invitation', { p_token: code.data });
  if (error) {
    if (error.code === '42501') return { error: 'This invitation is unavailable. Check your verified email or ask your administrator for a new code.' };
    console.error('Agency invitation acceptance failed', { code: error.code });
    return { error: 'Could not accept the invitation.' };
  }

  const slug = agencySlug.safeParse(data);
  if (!slug.success) return { error: 'Could not open the agency. Return to your agency list.' };
  redirect(`/agency/${slug.data}`);
}
