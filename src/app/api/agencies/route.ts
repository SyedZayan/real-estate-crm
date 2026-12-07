import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createServerSupabaseClient } from '@/lib/supabase/server';

const options = { headers: { 'Cache-Control': 'private, no-store' } };

const agencyInput = z.object({
  name: z.string().trim().min(2).max(100),
  slug: z.string().min(3).max(63).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
}).strict();

function errorResponse(error: string, status: number) {
  return NextResponse.json({ error }, { ...options, status });
}

async function workspaceSession() {
  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return { error: errorResponse('Agency service is unavailable.', 503) };
  }

  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return { error: errorResponse('Sign in to access agencies.', 401) };
  }

  return { supabase, user: data.user };
}

export async function GET() {
  const session = await workspaceSession();
  if (session.error) return session.error;

  const { data, error } = await session.supabase
    .from('agency_memberships')
    .select('role, agency:agencies!inner(id, name, slug)')
    .eq('user_id', session.user.id)
    .order('agency_id');

  if (error) {
    console.error('Failed to list agency memberships', { code: error.code });
    return errorResponse('Could not load your agencies.', 500);
  }

  return NextResponse.json({ memberships: data }, options);
}

export async function POST(request: Request) {
  const mediaType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if (mediaType !== 'application/json') {
    return errorResponse('Send agency details as JSON.', 415);
  }

  const session = await workspaceSession();
  if (session.error) return session.error;

  const input = agencyInput.safeParse(await request.json().catch(() => null));
  if (!input.success) {
    return errorResponse('Enter a valid agency name and URL slug.', 400);
  }

  const { data, error } = await session.supabase.rpc('create_agency', {
    p_name: input.data.name,
    p_slug: input.data.slug,
  });

  if (error) {
    if (error.code === '23505') return errorResponse('That agency URL is already in use.', 409);
    if (error.code === '42501') return errorResponse('Verify your email to create an agency.', 403);

    console.error('Failed to create agency', { code: error.code });
    return errorResponse('Could not create the agency.', 500);
  }

  return NextResponse.json({ agency: data }, { ...options, status: 201 });
}
