import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { InviteSalesRepForm } from '@/app/agencies/forms';
import { agencyMemberships, getAgencySession } from '@/lib/agencies/server';
import { agencySlug } from '@/lib/agencies/validation';

export default async function AgencyPortal({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!agencySlug.safeParse(slug).success) notFound();

  const session = await getAgencySession();
  if (session.status === 'signed-out') redirect('/agencies');
  if (session.status === 'unavailable') throw new Error('Agency session verification unavailable');

  const { data, error } = await agencyMemberships(session, slug);
  if (error) {
    console.error('Agency portal lookup failed', { code: error.code });
    throw new Error('Agency portal lookup failed');
  }

  const membership = data?.[0];
  if (!membership) notFound();

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-5 py-12">
      <Link href="/agencies" className="text-sm font-medium text-primary hover:underline">All agency workspaces</Link>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">{membership.agency.name}</h1>
        <p className="text-sm text-muted-foreground">{membership.role === 'admin' ? 'Administrator' : 'Sales representative'}</p>
      </header>
      <nav aria-label="Agency" className="flex flex-wrap gap-3">
        <Link href={`/agency/${slug}/leads`} className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
          {membership.role === 'admin' ? 'Leads' : 'My leads'}
        </Link>
        <Link href={`/agency/${slug}/properties`} className="rounded-md border border-input px-4 py-2 text-sm font-medium">
          Properties
        </Link>
      </nav>
      {membership.role === 'admin' && (
        <section className="max-w-md space-y-4 rounded-lg border bg-card p-5">
          <h2 className="font-semibold">Invite a salesperson</h2>
          <InviteSalesRepForm agencyId={membership.agency.id} />
        </section>
      )}
    </main>
  );
}
