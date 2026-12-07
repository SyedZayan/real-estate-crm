'use client';

import { AgencyForm, AgencySubmit } from '@/app/agencies/AgencyForm';
import { Input } from '@/components/ui/input';
import { leadStages } from '@/lib/agencies/leads';
import { addLeadNote, assignLead, changeStage, completeFollowUp, createLead } from './actions';

const field = 'block space-y-1 text-sm';
const control = 'block w-full rounded-md border border-input bg-background px-3 py-2 text-sm';
type Context = { slug: string; leadId: string };

export function NewLeadForm({ slug }: { slug: string }) {
  return <AgencyForm action={createLead.bind(null, slug)}>
    {(pending) => <>
      <label className={field}><span>Name</span><Input name="name" required maxLength={120} /></label>
      <label className={field}><span>Phone</span><Input type="tel" name="phone" required maxLength={40} /></label>
      <AgencySubmit pending={pending}>Add lead</AgencySubmit>
    </>}
  </AgencyForm>;
}

export function LeadStageForm({ context, stage }: { context: Context; stage: string }) {
  return <AgencyForm key={stage} action={changeStage.bind(null, context)}>
    {(pending) => <>
      <label className={field}><span>Stage</span><select name="stage" defaultValue={stage} className={control}>
        {leadStages.map((option) => <option key={option}>{option}</option>)}
      </select></label>
      <AgencySubmit pending={pending}>Save stage</AgencySubmit>
    </>}
  </AgencyForm>;
}

export function LeadAssignmentForm({ context, current, members }: {
  context: Context; current: string; members: { user_id: string; email: string }[];
}) {
  return <AgencyForm key={current} action={assignLead.bind(null, context)}>
    {(pending) => <>
      <label className={field}><span>Assigned to</span><select name="assigned_to" required defaultValue={current} className={control}>
        {!members.some(({ user_id }) => user_id === current) && <option value="">Choose a team member</option>}
        {members.map((member) => <option key={member.user_id} value={member.user_id}>{member.email}</option>)}
      </select></label>
      <AgencySubmit pending={pending}>Save assignment</AgencySubmit>
    </>}
  </AgencyForm>;
}

export function LeadNoteForm({ context }: { context: Context }) {
  return <AgencyForm action={addLeadNote.bind(null, context)}>
    {(pending) => <>
      <label className={field}><span>Note</span><textarea name="note" rows={3} required maxLength={4000} className={control} /></label>
      <label className={field}><span>Follow-up date (optional)</span><Input name="follow_up_on" type="date" /></label>
      <AgencySubmit pending={pending}>Add note</AgencySubmit>
    </>}
  </AgencyForm>;
}

export function CompleteFollowUpForm({ context, noteId }: { context: Context; noteId: string }) {
  return <AgencyForm action={completeFollowUp.bind(null, { ...context, noteId })}>
    {(pending) => <AgencySubmit pending={pending}>Mark complete</AgencySubmit>}
  </AgencyForm>;
}
