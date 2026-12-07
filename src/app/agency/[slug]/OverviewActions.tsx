'use client';

import { useState } from 'react';
import { OverviewActions } from '@/components/dashboard/OverviewActions';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { NewLeadForm } from './leads/LeadForms';

export function AgencyOverviewActions({ slug }: { slug: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <OverviewActions onAddLead={() => setOpen(true)} booking={{ href: `/agency/${slug}/properties` }} />
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader><DialogTitle>Add Lead</DialogTitle></DialogHeader>
        <NewLeadForm slug={slug} />
      </DialogContent>
    </Dialog>
  </>;
}
