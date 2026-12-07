import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import type { AgencyLead } from '@/lib/agencies/leads';
import { agencyWorkspace } from '@/lib/agencies/server';
import { CompleteFollowUpForm, LeadAssignmentForm, LeadNoteForm, LeadStageForm } from '../LeadForms';

const memberList = z.array(z.object({ user_id: z.uuid(), email: z.string() }));
const dateLabel = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });

interface LeadNote {
  id: string;
  body: string;
  follow_up_on: string | null;
  completed_at: string | null;
  created_at: string;
}

export default async function LeadPage({ params, searchParams }: {
  params: Promise<{ slug: string; leadId: string }>;
  searchParams: Promise<{ notes?: string }>;
}) {
  const { slug, leadId } = await params;
  if (!z.uuid().safeParse(leadId).success) notFound();
  const { supabase, agencyId, isAdmin } = await agencyWorkspace(slug);
  const { data: lead, error } = await supabase.from('agency_lead_pipeline')
    .select('id, name, phone, stage, saved_stage, assigned_to')
    .eq('agency_id', agencyId).eq('id', leadId).maybeSingle<AgencyLead>();
  if (error) {
    console.error('Lead lookup failed', { code: error.code });
    throw new Error('Could not load the lead');
  }
  if (!lead) notFound();

  const path = '/agency/' + slug + '/leads';
  const context = { slug, leadId };
  const notesQuery = (await searchParams).notes;
  const page = /^\d{1,5}$/.test(notesQuery ?? '') ? Math.max(1, Number(notesQuery)) : 1;
  const start = (page - 1) * 25;
  const [notes, members] = await Promise.all([
    supabase.from('agency_lead_notes').select('id, body, follow_up_on, completed_at, created_at')
      .eq('agency_id', agencyId).eq('lead_id', leadId)
      .order('created_at', { ascending: false }).order('id').range(start, start + 25).returns<LeadNote[]>(),
    isAdmin ? supabase.rpc('agency_assignable_members', { p_agency: agencyId }) : null,
  ]);
  const roster = members && !members.error ? memberList.safeParse(members.data) : null;
  const visibleNotes = notes.data?.slice(0, 25);
  const notesLink = (n: number) => path + '/' + leadId + '?notes=' + n;

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-5 py-10">
      <Link href={path} className="text-sm text-primary hover:underline">Back to leads</Link>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">{lead.name}</h1>
        <p className="text-sm text-muted-foreground">{lead.phone} · {lead.stage}</p>
      </header>
      <div className="grid gap-4 sm:grid-cols-2">
        <section className="space-y-3 rounded-lg border bg-card p-4">
          <h2 className="font-semibold">Lead stage</h2>
          {lead.stage === 'Booked' ? <p className="text-sm">This lead has an active booking.</p> : <LeadStageForm context={context} stage={lead.saved_stage} />}
        </section>
        {isAdmin && <section className="space-y-3 rounded-lg border bg-card p-4">
          <h2 className="font-semibold">Assignment</h2>
          {roster?.success
            ? <LeadAssignmentForm context={context} current={lead.assigned_to} members={roster.data} />
            : <p role="alert" className="text-sm">Could not load the team list. Refresh to try again.</p>}
        </section>}
      </div>
      <section className="space-y-4 rounded-lg border bg-card p-4">
        <h2 className="font-semibold">Notes and follow-ups</h2>
        <LeadNoteForm context={context} />
        {notes.error && <p role="alert" className="text-sm">Could not load the notes. Refresh to try again.</p>}
        {!!visibleNotes?.length && <ul className="divide-y border-t">
          {visibleNotes.map((note) => <li key={note.id} className="space-y-2 py-3">
            <p className="whitespace-pre-wrap break-words text-sm">{note.body}</p>
            <p className="text-xs text-muted-foreground">
              {dateLabel.format(new Date(note.created_at))}
              {note.follow_up_on && (' · Follow up ' + dateLabel.format(new Date(note.follow_up_on)))}
              {note.completed_at && ' · Complete'}
            </p>
            {note.follow_up_on && !note.completed_at && <CompleteFollowUpForm context={context} noteId={note.id} />}
          </li>)}
        </ul>}
        {(page > 1 || (notes.data?.length ?? 0) > 25) && <nav aria-label="Note pages" className="flex gap-4 text-sm text-primary">
          {page > 1 && <Link href={notesLink(page - 1)}>Newer notes</Link>}
          {(notes.data?.length ?? 0) > 25 && <Link href={notesLink(page + 1)}>Older notes</Link>}
        </nav>}
      </section>
    </main>
  );
}
