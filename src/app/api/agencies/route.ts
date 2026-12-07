import { NextResponse } from 'next/server';
import { agencyMemberships, getAgencySession } from '@/lib/agencies/server';
import { agencyInput } from '@/lib/agencies/validation';

const options = { headers: { 'Cache-Control': 'private, no-store' } };

function errorResponse(error: string, status: number) {
  return NextResponse.json({ error }, { ...options, status });
}

async function workspaceSession() {
  const session = await getAgencySession();
  if (session.status === 'unavailable') {
    return { error: errorResponse('Agency service is unavailable.', 503) };
  }

  if (session.status === 'signed-out') {
    return { error: errorResponse('Sign in to access agencies.', 401) };
  }

  return session;
}

export async function GET() {
  const session = await workspaceSession();
  if ('error' in session) return session.error;

  const { data, error } = await agencyMemberships(session);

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
  if ('error' in session) return session.error;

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
