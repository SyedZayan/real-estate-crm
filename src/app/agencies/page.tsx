import Link from 'next/link';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { agencyEntry } from '@/lib/agencies/onboarding';
import { agencyMemberships, getAgencySession } from '@/lib/agencies/server';
import { AgencyRequestForm, AgencySignOutForm, NewAgencyForm } from './forms';

const agencyRequests = z.array(z.object({ agency_name: z.string(), status: z.enum(['pending', 'declined']) }));

export default async function AgenciesPage({ searchParams }: { searchParams: Promise<{ mode?: string; choose?: string }> }) {
  const query = await searchParams;
  const mode = agencyEntry(query.mode);
  const session = await getAgencySession();
  if (session.status === 'signed-out') {
    redirect({ signin: '/login', register: '/register-agency', join: '/join-agency' }[mode]);
  }
  const memberships = session.status === 'signed-in' ? await agencyMemberships(session) : null;
  if (mode === 'signin' && query.choose !== '1' && memberships?.data?.length === 1) {
    redirect(`/agency/${memberships.data[0].agency.slug}`);
  }
  const requests = session.status === 'signed-in' ? await session.supabase.rpc('my_agency_join_requests') : null;
  const requestsResult = agencyRequests.safeParse(requests?.data);
  const needsApproval = mode === 'signin' && !memberships?.data?.length && requestsResult.success && requestsResult.data.length > 0;

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-5 py-12">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{mode === 'register' ? 'Set up your agency' : mode === 'join' ? 'Join an agency' : needsApproval ? 'Agency access' : 'Your agencies'}</h1>
        {session.status === 'signed-in' && <AgencySignOutForm />}
      </header>
      {session.status === 'unavailable' && <p role="alert">Agency workspaces are temporarily unavailable.</p>}
      {session.status === 'signed-in' && <>
        {memberships?.error && <p role="alert">Could not load your agencies. Refresh to try again.</p>}
        {!!memberships?.data?.length && (
          <ul className="divide-y rounded-lg border bg-card">
            {memberships.data.map(({ agency, role }) => (
              <li key={agency.id}>
                <Link className="flex justify-between gap-3 p-4 hover:bg-muted focus-visible:bg-muted" href={`/agency/${agency.slug}`}>
                  <span className="font-medium">{agency.name}</span>
                  <span className="text-sm text-muted-foreground">{role === 'admin' ? 'Administrator' : 'Sales representative'}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {mode !== 'signin' && <section className="max-w-md rounded-lg border bg-card p-5">
          {mode === 'register' ? <NewAgencyForm /> : <AgencyRequestForm />}
        </section>}
        {requests?.error && <p role="alert" className="text-sm">Could not check your join requests. Refresh to try again.</p>}
        {requestsResult.success && requestsResult.data.length > 0 && <ul className="divide-y rounded-xl border bg-card">
          {requestsResult.data.map(({ agency_name, status }, index) => <li key={`${agency_name}-${index}`} className="space-y-1 p-4">
            <p className="font-medium">{agency_name}</p>
            <p className="text-sm text-muted-foreground">{status === 'pending'
              ? 'Waiting for the agency owner to approve your request.'
              : 'Your request was declined. Contact the agency owner if you need access.'}</p>
          </li>)}
        </ul>}
        {mode === 'signin' && <nav aria-label="Agency options" className="flex flex-wrap gap-5 text-sm font-medium text-primary">
          <Link href="/agencies?mode=register" className="hover:underline">Register an agency</Link>
          <Link href="/agencies?mode=join" className="hover:underline">Request agency access</Link>
        </nav>}
      </>}
    </main>
  );
}
