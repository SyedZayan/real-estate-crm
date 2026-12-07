import { notFound, redirect } from 'next/navigation';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { agencySlug } from './validation';

export async function getAgencySession() {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return { status: 'unavailable' } as const;

  const { data, error } = await supabase.auth.getUser();
  if (error && error.name !== 'AuthSessionMissingError' && error.status !== 401 && error.status !== 403) {
    console.error('Agency session check failed', { code: error.code, status: error.status });
    return { status: 'unavailable' } as const;
  }
  if (error || !data.user) return { status: 'signed-out' } as const;

  return { status: 'signed-in', supabase, user: data.user } as const;
}

export async function agencyMemberships(
  session: Extract<Awaited<ReturnType<typeof getAgencySession>>, { status: 'signed-in' }>,
  slug?: string,
) {
  const query = session.supabase
    .from('agency_memberships')
    .select('role, agency:agencies!inner(id, name, slug)')
    .eq('user_id', session.user.id);

  if (slug !== undefined) query.eq('agency.slug', slug);

  return query.order('agency_id').overrideTypes<{
    role: 'admin' | 'sales_rep';
    agency: { id: string; name: string; slug: string };
  }[], { merge: false }>();
}

export async function agencyWorkspace(slug: string) {
  if (!agencySlug.safeParse(slug).success) notFound();
  const session = await getAgencySession();
  if (session.status === 'signed-out') redirect('/agencies');
  if (session.status === 'unavailable') throw new Error('Agency service is unavailable');

  const { data, error } = await agencyMemberships(session, slug);
  if (error) {
    console.error('Agency workspace lookup failed', { code: error.code });
    throw new Error('Could not load the workspace');
  }

  const membership = data?.[0];
  if (!membership) notFound();
  const email = session.user.email ?? '';
  const fullName = session.user.user_metadata.full_name;
  return {
    supabase: session.supabase,
    agencyId: membership.agency.id,
    agencyName: membership.agency.name,
    isAdmin: membership.role === 'admin',
    user: {
      id: session.user.id,
      email,
      full_name: typeof fullName === 'string' && fullName.trim() ? fullName.trim() : email.split('@')[0] || 'there',
      role: membership.role,
    },
  };
}
