'use server';

import { revalidatePath } from 'next/cache';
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
