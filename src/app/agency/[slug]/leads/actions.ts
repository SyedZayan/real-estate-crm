'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import type { FormResult } from '@/app/agencies/actions';
import { leadStages } from '@/lib/agencies/leads';
import { agencyWorkspace } from '@/lib/agencies/server';

type LeadContext = { slug: string; leadId: string };

function leadPath(slug: string) {
  return '/agency/' + slug + '/leads';
}

function leadError(error: { code: string }, fallback: string): FormResult {
  if (error.code === '42501') return { error: 'You no longer have access to make this change.' };
  console.error('Lead update failed', { code: error.code });
  return { error: fallback };
}

function refreshLead(context: LeadContext) {
  revalidatePath(leadPath(context.slug));
  revalidatePath(leadPath(context.slug) + '/' + context.leadId);
}

export async function createLead(slug: string, _: FormResult, form: FormData): Promise<FormResult> {
  const { supabase, agencyId } = await agencyWorkspace(slug);
  const input = z.object({ name: z.string().trim().min(1).max(120), phone: z.string().trim().min(1).max(40) })
    .safeParse({ name: form.get('name'), phone: form.get('phone') });
  if (!input.success) return { error: 'Enter the lead’s name and phone number.' };

  const { data, error } = await supabase.rpc('add_agency_lead', { p_agency: agencyId, p_name: input.data.name, p_phone: input.data.phone });
  if (error) return leadError(error, 'Could not add the lead.');
  const id = z.uuid().safeParse(data);
  if (!id.success) return { error: 'Could not open the saved lead. Return to Leads.' };
  revalidatePath(leadPath(slug));
  redirect(leadPath(slug) + '/' + id.data);
}

export async function changeStage(context: LeadContext, _: FormResult, form: FormData): Promise<FormResult> {
  const { supabase, agencyId } = await agencyWorkspace(context.slug);
  const stage = z.enum(leadStages).safeParse(form.get('stage'));
  if (!stage.success) return { error: 'Choose a lead stage.' };

  const { error } = await supabase.rpc('update_agency_lead_stage', { p_agency: agencyId, p_lead: context.leadId, p_stage: stage.data });
  if (error) return leadError(error, 'Could not update the stage.');
  refreshLead(context);
  return { message: 'Stage updated.' };
}

export async function assignLead(context: LeadContext, _: FormResult, form: FormData): Promise<FormResult> {
  const { supabase, agencyId, isAdmin } = await agencyWorkspace(context.slug);
  if (!isAdmin) return { error: 'Only an agency administrator can assign leads.' };
  const user = z.uuid().safeParse(form.get('assigned_to'));
  if (!user.success) return { error: 'Choose a team member.' };

  const { error } = await supabase.rpc('assign_agency_lead', { p_agency: agencyId, p_lead: context.leadId, p_user: user.data });
  if (error) return leadError(error, 'Could not assign the lead. Check that the team member is still active.');
  refreshLead(context);
  return { message: 'Lead assigned.' };
}

export async function addLeadNote(context: LeadContext, _: FormResult, form: FormData): Promise<FormResult> {
  const { supabase, agencyId } = await agencyWorkspace(context.slug);
  const note = z.object({ body: z.string().trim().min(1).max(4000), date: z.iso.date().nullable() })
    .safeParse({ body: form.get('note'), date: form.get('follow_up_on') || null });
  if (!note.success) return { error: 'Enter a note and check the follow-up date.' };

  const { error } = await supabase.rpc('add_agency_lead_note', {
    p_agency: agencyId, p_lead: context.leadId, p_body: note.data.body, p_follow_up_on: note.data.date,
  });
  if (error) return leadError(error, 'Could not add the note.');
  refreshLead(context);
  return { message: 'Note added.' };
}

export async function completeFollowUp(context: LeadContext & { noteId: string }): Promise<FormResult> {
  const { supabase, agencyId } = await agencyWorkspace(context.slug);
  const { error } = await supabase.rpc('complete_agency_follow_up', {
    p_agency: agencyId, p_lead: context.leadId, p_note: context.noteId,
  });
  if (error) return leadError(error, 'Could not complete the follow-up.');
  refreshLead(context);
  return { message: 'Follow-up completed.' };
}
