import { notFound } from 'next/navigation';
import { z } from 'zod';
import { InviteSalesRepForm } from '@/app/agencies/forms';
import { agencyWorkspace } from '@/lib/agencies/server';
import { TeamAccessForm } from './TeamAccessForm';

const roster = z.array(z.object({
  user_id: z.uuid(),
  email: z.string(),
  role: z.enum(['admin', 'sales_rep']),
  status: z.enum(['active', 'revoked']),
}));

export default async function AgencyTeamPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { supabase, agencyId, isAdmin } = await agencyWorkspace(slug);
  if (!isAdmin) notFound();
  const { data, error } = await supabase.rpc('agency_team_members', { p_agency: agencyId });
  const members = roster.safeParse(data);

  return <main className="mx-auto w-full max-w-4xl space-y-6 px-5 py-8 lg:px-8">
    <h1 className="text-2xl font-semibold">Team</h1>
    <section className="max-w-md space-y-3 rounded-lg border bg-card p-4">
      <h2 className="font-semibold">Invite a salesperson</h2>
      <InviteSalesRepForm agencyId={agencyId} />
    </section>
    <section className="space-y-3">
      <h2 className="font-semibold">Team members</h2>
      {error || !members.success ? <p role="alert">Could not load your team. Refresh to try again.</p> : (
        <ul className="divide-y rounded-lg border bg-card">
          {members.data.map((member) => (
            <li key={member.user_id} className="space-y-2 p-4">
              <p className="break-all text-sm font-medium">{member.email}</p>
              <p className="text-sm text-muted-foreground">
                {member.role === 'admin' ? 'Administrator' : 'Sales representative'} · {member.status === 'active' ? 'Active' : 'Access removed'}
              </p>
              {member.role === 'sales_rep' && (
                <details className="space-y-3">
                  <summary className="cursor-pointer text-sm text-primary">Manage access</summary>
                  <TeamAccessForm slug={slug} userId={member.user_id} active={member.status === 'active'} />
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  </main>;
}
