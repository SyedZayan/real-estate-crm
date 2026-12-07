'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { AgencyEntry } from '@/lib/agencies/onboarding';
import { AgencyForm, AgencySubmit } from './AgencyForm';
import { acceptAgencyInvitation, authenticateAgencyAccount, createAgency, inviteSalesRep, signOutAgencyAccount } from './actions';

export function AgencyAccountForm({ mode }: { mode: AgencyEntry }) {
  return (
    <AgencyForm action={authenticateAgencyAccount.bind(null, mode)}>
      {(pending) => <>
        <label className="block space-y-1 text-sm"><span>Email</span><Input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
        <label className="block space-y-1 text-sm"><span>Password</span><Input name="password" type="password" autoComplete="current-password" required maxLength={1024} /></label>
        {mode === 'join' && <label className="block space-y-1 text-sm"><span>Invitation code (for new accounts)</span><Input name="code" autoComplete="off" maxLength={64} /></label>}
        <div className="flex flex-wrap gap-2">
          {mode !== 'signin' && <Button type="submit" name="intent" value="register" disabled={pending}>
            {mode === 'register' ? 'Create owner account' : 'Create invited account'}
          </Button>}
          <Button type="submit" name="intent" value="sign-in" variant={mode === 'signin' ? 'default' : 'outline'} disabled={pending}>Sign in</Button>
        </div>
      </>}
    </AgencyForm>
  );
}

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

export function AcceptInvitationForm() {
  return (
    <AgencyForm action={acceptAgencyInvitation}>
      {(pending) => <>
        <label className="block space-y-1 text-sm"><span>Invitation code</span><Input name="code" required autoComplete="off" maxLength={64} /></label>
        <AgencySubmit pending={pending}>Join agency</AgencySubmit>
      </>}
    </AgencyForm>
  );
}

export function InviteSalesRepForm({ agencyId }: { agencyId: string }) {
  return (
    <AgencyForm action={inviteSalesRep.bind(null, agencyId)}>
      {(pending) => <>
        <label className="block space-y-1 text-sm"><span>Salesperson’s email</span><Input name="email" type="email" required maxLength={254} /></label>
        <AgencySubmit pending={pending}>Create invitation code</AgencySubmit>
      </>}
    </AgencyForm>
  );
}

export function AgencySignOutForm() {
  return <AgencyForm action={signOutAgencyAccount}>
    {(pending) => <Button disabled={pending} type="submit" variant="outline">Sign out</Button>}
  </AgencyForm>;
}
