import { createServerSupabaseClient } from '@/lib/supabase/server';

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
