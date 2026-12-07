import { notFound } from 'next/navigation';
import { z } from 'zod';
import { AgencyCode } from '@/components/layout/AgencyCode';
import { agencyWorkspace } from '@/lib/agencies/server';
import { JoinRequestForm } from './JoinRequestForm';
import { TeamAccessForm } from './TeamAccessForm';

const roster = z.array(z.object({
  user_id: z.uuid(),
  email: z.string(),
  role: z.enum(['admin', 'sales_rep']),
  status: z.enum(['active', 'revoked']),
}));
const joinRequests = z.array(z.object({ id: z.uuid(), email: z.string() }));

export default async function AgencyTeamPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { supabase, agencyId, isAdmin } = await agencyWorkspace(slug);
  if (!isAdmin) notFound();
  const [team, joinCode, pending] = await Promise.all([
    supabase.rpc('agency_team_members', { p_agency: agencyId }),
    supabase.rpc('agency_join_code', { p_agency: agencyId }),
    supabase.rpc('agency_pending_requests', { p_agency: agencyId }),
  ]);
  const members = roster.safeParse(team.data);
  const requests = joinRequests.safeParse(pending.data);

  return <div className="space-y-6">
    <h1 className="text-2xl font-semibold">Team</h1>
    <section className="space-y-3 rounded-lg border bg-card p-4">
      <h2 className="font-semibold">Agency code</h2>
      <p className="text-sm text-muted-foreground">Share this code with staff. Their requests will appear below after they verify their email and sign in.</p>
      {typeof joinCode.data === 'string' && !joinCode.error ? <AgencyCode code={joinCode.data} /> : <p role="alert">Could not load the agency code.</p>}
    </section>
    <section className="space-y-3">
      <h2 className="font-semibold">Join requests</h2>
      {pending.error || !requests.success ? <p role="alert">Could not load join requests.</p> : requests.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">No pending requests.</p>
      ) : <ul className="divide-y rounded-lg border bg-card">
        {requests.data.map((request) => <li key={request.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
          <span className="break-all text-sm font-medium">{request.email}</span>
          <JoinRequestForm slug={slug} requestId={request.id} />
        </li>)}
      </ul>}
    </section>
    <section className="space-y-3">
      <h2 className="font-semibold">Team members</h2>
      {team.error || !members.success ? <p role="alert">Could not load your team. Refresh to try again.</p> : (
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
  </div>;
}
