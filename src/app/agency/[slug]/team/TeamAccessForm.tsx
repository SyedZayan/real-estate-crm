'use client';

import { AgencyForm, AgencySubmit } from '@/app/agencies/AgencyForm';
import { updateSalesAccess } from './actions';

export function TeamAccessForm({ slug, userId, active }: { slug: string; userId: string; active: boolean }) {
  return <AgencyForm action={updateSalesAccess.bind(null, slug, userId, !active)}>
    {(pending) => <>
      {active && <label className="flex gap-2 text-sm"><input name="confirm" type="checkbox" required /> Remove access to this agency</label>}
      <AgencySubmit pending={pending}>{active ? 'Remove access' : 'Restore access'}</AgencySubmit>
    </>}
  </AgencyForm>;
}
