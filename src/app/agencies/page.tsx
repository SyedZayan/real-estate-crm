import Link from 'next/link';
import { agencyMemberships, getAgencySession } from '@/lib/agencies/server';
import { AcceptInvitationForm, AgencyAccountForm, AgencySignOutForm, NewAgencyForm } from './forms';

export default async function AgenciesPage() {
  const session = await getAgencySession();
  const memberships = session.status === 'signed-in' ? await agencyMemberships(session) : null;

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-5 py-12">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Agency workspaces</h1>
        {session.status === 'signed-in' && <AgencySignOutForm />}
      </header>
      {session.status === 'unavailable' && <p role="alert">Agency workspaces are temporarily unavailable.</p>}
      {session.status === 'signed-out' && (
        <section className="max-w-md rounded-lg border bg-card p-5">
          <AgencyAccountForm />
        </section>
      )}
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
        <div className="grid gap-4 sm:grid-cols-2">
          <section className="space-y-4 rounded-lg border bg-card p-5">
            <h2 className="font-semibold">Register an agency</h2>
            <NewAgencyForm />
          </section>
          <section className="space-y-4 rounded-lg border bg-card p-5">
            <h2 className="font-semibold">Accept an invitation</h2>
            <AcceptInvitationForm />
          </section>
        </div>
      </>}
    </main>
  );
}
