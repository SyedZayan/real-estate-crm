'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { FormResult } from '@/app/agencies/actions';
import { agencyWorkspace } from '@/lib/agencies/server';

export async function updateSalesAccess(slug: string, userId: string, active: boolean, _: FormResult, form: FormData): Promise<FormResult> {
  const { supabase, agencyId, isAdmin } = await agencyWorkspace(slug);
  if (!isAdmin) return { error: 'Only an administrator can change team access.' };
  if (!active && form.get('confirm') !== 'on') return { error: 'Confirm that you want to remove this person’s access.' };

  const { error } = await supabase.rpc('set_agency_sales_access', { p_agency: agencyId, p_user: userId, p_active: active });
  if (error) {
    console.error('Team access update failed', { code: error.code });
    return { error: 'Could not change this person’s access.' };
  }
  revalidatePath('/agency/' + slug + '/team');
  return { message: active ? 'Access restored.' : 'Agency access removed.' };
}

export async function reviewJoinRequest(slug: string, requestId: string, _: FormResult, form: FormData): Promise<FormResult> {
  const { supabase, agencyId, isAdmin } = await agencyWorkspace(slug);
  if (!isAdmin) return { error: 'Only an agency administrator can review requests.' };

  const decision = z.enum(['approve', 'decline']).safeParse(form.get('decision'));
  if (!z.uuid().safeParse(requestId).success || !decision.success) return { error: 'Choose whether to approve or decline the request.' };
  const approve = decision.data === 'approve';
  const { error } = await supabase.rpc('review_agency_join_request', { p_agency: agencyId, p_request: requestId, p_approve: approve });
  if (error?.code === 'P0001') {
    revalidatePath(`/agency/${slug}/team`);
    return { error: 'This request has already been reviewed.' };
  }
  if (error?.code === '42501') return { error: 'Could not grant access. For a removed member, use Restore access in Team members.' };
  if (error) {
    console.error('Agency join review failed', { code: error.code });
    return { error: 'Could not review the request. Try again.' };
  }
  revalidatePath(`/agency/${slug}/team`);
  return { message: approve ? 'Salesperson approved.' : 'Request declined.' };
}
