'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AgencyForm, AgencySubmit } from './AgencyForm';
import { createAgency, requestAgencyAccess, signOutAgencyAccount } from './actions';

export function NewAgencyForm() {
  return (
    <AgencyForm action={createAgency}>
      {(pending) => <>
        <label className="block space-y-1 text-sm"><span>Agency name</span><Input name="name" required minLength={2} maxLength={100} /></label>
        <AgencySubmit pending={pending}>Create agency</AgencySubmit>
      </>}
    </AgencyForm>
  );
}

export function AgencyRequestForm() {
  return (
    <AgencyForm action={requestAgencyAccess}>
      {(pending) => <>
        <label className="block space-y-1 text-sm"><span>Agency code</span><Input name="code" required autoComplete="off" maxLength={32} /></label>
        <AgencySubmit pending={pending}>Request access</AgencySubmit>
      </>}
    </AgencyForm>
  );
}

export function AgencySignOutForm() {
  return <AgencyForm action={signOutAgencyAccount}>
    {(pending) => <Button disabled={pending} type="submit" variant="outline">Sign out</Button>}
  </AgencyForm>;
}
