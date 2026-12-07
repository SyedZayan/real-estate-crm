'use client';

import { AgencyForm } from '@/app/agencies/AgencyForm';
import { Button } from '@/components/ui/button';
import { reviewJoinRequest } from './actions';

export function JoinRequestForm({ slug, requestId }: { slug: string; requestId: string }) {
  return <AgencyForm action={reviewJoinRequest.bind(null, slug, requestId)}>
    {(pending) => <div className="flex gap-2">
      <Button type="submit" name="decision" value="approve" disabled={pending}>Approve</Button>
      <Button type="submit" name="decision" value="decline" variant="outline" disabled={pending}>Decline</Button>
    </div>}
  </AgencyForm>;
}
