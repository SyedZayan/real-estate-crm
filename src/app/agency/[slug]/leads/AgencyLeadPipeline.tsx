'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { LayoutGrid, List, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { LeadKanban } from '@/components/leads/LeadKanban';
import { LeadTable } from '@/components/leads/LeadTable';
import type { PipelineLead } from '@/components/leads/PipelineLead';
import type { LeadStage } from '@/lib/types/crm';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { changeStage } from './actions';
import { NewLeadForm } from './LeadForms';

export function AgencyLeadPipeline({ slug, leads, filters, isAdmin }: {
  slug: string; leads: PipelineLead[]; filters: ReactNode; isAdmin: boolean;
}) {
  const [view, setView] = useState<'pipeline' | 'table'>('pipeline');
  const [adding, setAdding] = useState(false);
  const router = useRouter();
  const base = `/agency/${slug}`;

  async function updateStage(leadId: string, stage: LeadStage) {
    const form = new FormData();
    form.set('stage', stage);
    const result = await changeStage({ slug, leadId }, {}, form);
    if (result.error) toast.error(result.error);
    else toast.success('Lead stage updated.');
  }

  const shared = {
    leads, leadPath: `${base}/leads`, bookedViaBooking: true, onStageChange: updateStage,
    onBookLead: (lead: PipelineLead) => router.push(`${base}/properties?buyerId=${lead.id}`),
  };

  return <div className="space-y-5 sm:space-y-6">
    <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
      <div>
        <h2 className="text-xl font-bold tracking-tight sm:text-2xl">{isAdmin ? 'Lead Management' : 'My Leads'}</h2>
        <p className="mt-1 text-xs text-muted-foreground sm:text-sm">Track buyers through the sales pipeline.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
        <div className="flex shrink-0 rounded-md border bg-muted p-1 shadow-2xs">
          {([{ value: 'pipeline', label: 'Pipeline', icon: LayoutGrid }, { value: 'table', label: 'Table', icon: List }] as const)
            .map(({ value, label, icon: Icon }) => <button key={value} type="button" aria-pressed={view === value} onClick={() => setView(value)}
              className={`flex cursor-pointer items-center gap-1.5 rounded px-2.5 py-1 text-xs font-semibold ${view === value ? 'bg-background text-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground'}`}>
              <Icon className="size-3" />{label}
            </button>)}
        </div>
        <Button onClick={() => setAdding(true)} className="gap-1.5 text-xs font-semibold"><Plus className="size-3.5" /> Add Lead</Button>
      </div>
    </div>
    {filters}
    {view === 'pipeline' ? <LeadKanban {...shared} /> : <LeadTable {...shared} />}
    <Dialog open={adding} onOpenChange={setAdding}>
      <DialogContent>
        <DialogHeader><DialogTitle>Add Lead</DialogTitle></DialogHeader>
        <NewLeadForm slug={slug} />
      </DialogContent>
    </Dialog>
  </div>;
}
