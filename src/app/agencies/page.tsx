import Link from 'next/link';
import { redirect } from 'next/navigation';
import { agencyEntry } from '@/lib/agencies/onboarding';
import { agencyMemberships, getAgencySession } from '@/lib/agencies/server';
import { AcceptInvitationForm, AgencySignOutForm, NewAgencyForm } from './forms';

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

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-5 py-12">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{mode === 'register' ? 'Set up your agency' : mode === 'join' ? 'Join an agency' : 'Your agencies'}</h1>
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
          {mode === 'register' ? <NewAgencyForm /> : <AcceptInvitationForm />}
        </section>}
        {mode === 'signin' && <nav aria-label="Agency options" className="flex flex-wrap gap-5 text-sm font-medium text-primary">
          <Link href="/agencies?mode=register" className="hover:underline">Register an agency</Link>
          <Link href="/agencies?mode=join" className="hover:underline">Accept an invitation</Link>
        </nav>}
      </>}
    </main>
  );
}
