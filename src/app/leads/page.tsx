'use client';
import { useLive } from '@/lib/live';
import {can} from '@/lib/permissions';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import React, { useState, useEffect } from 'react';
import { Lead, LeadStage, Profile } from '@/lib/types/crm';
import { crmService } from '@/lib/crm-service';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { LeadTable } from '@/components/leads/LeadTable';
import { LeadKanban } from '@/components/leads/LeadKanban';
import { LeadModal } from '@/components/leads/LeadModal';
import { BookingModal } from '@/components/bookings/BookingModal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Search, Plus, LayoutGrid, List, Filter } from 'lucide-react';
import { toast } from 'sonner';

const LeadTools = dynamic(() => import('@/components/leads/LeadTools'));
export default function LeadsPage() {
  const [tools, setTools] = useState(false);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [viewMode, setViewMode] = useState<'kanban' | 'table'>('kanban');
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<string>('All');
  const [assignedFilter, setAssignedFilter] = useState<string>('All');

  // Modals state
  const [isLeadModalOpen, setIsLeadModalOpen] = useState(false);
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);
  const [activeLeadForBooking, setActiveLeadForBooking] = useState<Lead | null>(null);

  const [lost, setLost] = useState<Lead>();
  const [priority, setPriority] = useState('');
  const [archived, setArchived] = useState(false);
  const live = useLive('leads');
  const [revision, loadLeads] = React.useReducer((n) => n + 1, 0);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(true);
  const [failure, setFailure] = useState('');
  const [term, setTerm] = useState('');
  const request = React.useRef<AbortController | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setTerm(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    const team = () => {
      void crmService.getAllProfiles().then(setProfiles);
    };
    team();
    const reset = () => {
      team();
      loadLeads();
    };
    window.addEventListener('crm-user-changed', reset);
    window.addEventListener('crm-data-reset', reset);
    return () => {
      window.removeEventListener('crm-user-changed', reset);
      window.removeEventListener('crm-data-reset', reset);
    };
  }, [live]);
  const fetchPage = React.useCallback(
    async (offset = 0) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setBusy(true);
      setFailure('');
      try {
        const batch = await crmService.getLeads({
          stage: stageFilter as LeadStage | 'All',
          assignedTo: assignedFilter,
          search: term,
          priority,
          archived,
          offset,
          limit: 61,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setMore(batch.length > 60);
        setLeads((prev) =>
          offset
            ? [...new Map([...prev, ...batch.slice(0, 60)].map((l) => [l.id, l])).values()]
            : batch.slice(0, 60),
        );
      } catch (err) {
        if (!controller.signal.aborted)
          setFailure(err instanceof Error ? err.message : 'Could not load leads.');
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    },
    [stageFilter, assignedFilter, term, priority, archived],
  );
  useEffect(() => {
    const timer = setTimeout(() => void fetchPage(), 0);
    return () => {
      clearTimeout(timer);
      request.current?.abort();
    };
  }, [fetchPage, revision, live]);

  const handleStageChange = async (leadId: string, newStage: LeadStage) => {
    if (newStage === 'Lost') {
      setLost(leads.find((l) => l.id === leadId));
      return;
    }
    try {
      await crmService.updateLeadStage(leadId, newStage);
    } catch {
      toast.error('Could not update this lead. Check your access and try again.');
      return;
    }
    toast.success(`Lead stage updated to ${newStage}`);
    loadLeads();
  };

  const visibleLeads = leads.map((lead) => ({
    ...lead,
    assigned_profile: profiles.find((p) => p.id === lead.assigned_to) ?? lead.assigned_profile,
  }));

  const handleOpenBooking = (lead: Lead) => {
    setActiveLeadForBooking(lead);
    setIsBookingModalOpen(true);
  };

  const leadActions = (
    <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
      <Button variant="outline" onClick={() => setTools(true)}>Lead tools</Button>
      {/* View Toggle */}
      <div className="bg-muted p-1 rounded-md border border-border flex items-center shadow-2xs shrink-0">
        <button
          type="button"
          onClick={() => setViewMode('kanban')}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold transition cursor-pointer ${
            viewMode === 'kanban'
              ? 'bg-background text-foreground shadow-2xs'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <LayoutGrid className="h-3 w-3" />
          Pipeline
        </button>
        <button
          type="button"
          onClick={() => setViewMode('table')}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold transition cursor-pointer ${
            viewMode === 'table'
              ? 'bg-background text-foreground shadow-2xs'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <List className="h-3 w-3" />
          Table
        </button>
      </div>

      <Button
        disabled={!can('create')} onClick={() => setIsLeadModalOpen(true)}
        size="sm"
        className="h-8 text-xs font-semibold flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer flex-1 sm:flex-none whitespace-nowrap"
      >
        <Plus className="h-3.5 w-3.5" />
        Add Lead
      </Button>
    </div>
  );

  return (
    <DashboardShell
      title="Leads & Pipeline"
      subtitle="Track buyer prospects, qualify opportunities, and drive zero missed follow-ups."
    >
      <div className="space-y-5 sm:space-y-6">
        {/* Page Title & Main Actions Row */}
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center lg:justify-between">
          <div className="min-w-0">
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              Lead Management
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground mt-1">
              Track buyer prospects through the 7-stage pipeline.
            </p>
          </div>
          {leadActions}
        </div>
        {tools && <LeadTools close={() => setTools(false)} changed={loadLeads} />}
        {/* Search & Filter Bar */}
        <div className="flex flex-col gap-3 bg-card p-3 rounded-lg border border-border shadow-2xs lg:flex-row lg:items-center">
          {/* Search */}
          <div className="relative flex-1 w-full min-w-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search leads by name, phone, email..."
              className="pl-9 text-xs bg-muted/30 border-border/70"
            />
          </div>

          {/* Filters */}
          <div className="flex items-center gap-2 w-full lg:w-auto flex-wrap sm:flex-nowrap">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground whitespace-nowrap shrink-0">
              <Filter className="h-3.5 w-3.5 text-muted-foreground" />
              <span className="hidden sm:inline">Filters:</span>
            </div>

            {/* Stage Filter */}
            <Select value={stageFilter} onValueChange={(val) => val && setStageFilter(val)}>
              <SelectTrigger className="flex-1 sm:flex-none sm:w-[140px] text-xs h-9 bg-muted/30 min-w-0">
                <SelectValue placeholder="All Stages" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="All">All Stages</SelectItem>
                <SelectItem value="New">New</SelectItem>
                <SelectItem value="Contacted">Contacted</SelectItem>
                <SelectItem value="Site Visit">Site Visit</SelectItem>
                <SelectItem value="Interested">Interested</SelectItem>
                <SelectItem value="Negotiation">Negotiation</SelectItem>
                <SelectItem value="Booked">Booked</SelectItem>
                <SelectItem value="Lost">Lost</SelectItem>
              </SelectContent>
            </Select>

            {/* Assigned Agent Filter */}
            <Select value={assignedFilter} onValueChange={(val) => val && setAssignedFilter(val)}>
              <SelectTrigger className="flex-1 sm:flex-none sm:w-[150px] text-xs h-9 bg-muted/30 min-w-0">
                <span className="truncate">
                  {profiles.find((p) => p.id === assignedFilter)?.full_name ?? 'All agents'}
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="All">All Sales Reps</SelectItem>
                {profiles.map((p) => (
                  <SelectItem key={p.id} value={p.id} className="text-xs">
                    {p.full_name.split(' ')[0]} ({p.role === 'admin' ? 'Admin' : 'Rep'})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex gap-1 rounded-xl border bg-card p-1">
            {['', 'Hot', 'Warm', 'Cold'].map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={priority === v}
                onClick={() => setPriority(v)}
                className="rounded-lg px-3 py-2 font-medium aria-pressed:bg-primary aria-pressed:text-primary-foreground"
              >
                {v || 'All priorities'}
              </button>
            ))}
          </div>
          <Button
            variant={archived ? 'default' : 'outline'}
            size="sm"
            aria-pressed={archived}
            onClick={() => setArchived(!archived)}
          >
            {archived ? 'Back to pipeline' : 'Archived'}
          </Button>
          <span className="ml-auto text-muted-foreground" role="status">
            {busy ? 'Loading…' : leads.length + ' shown'}
          </span>
        </div>
        {failure ? (
          <div role="alert">
            {failure}{' '}
            <Button variant="outline" onClick={() => loadLeads()}>
              Retry
            </Button>
          </div>
        ) : busy && !leads.length ? null : archived ? (
          <div className="divide-y rounded-xl border bg-card">
            {visibleLeads.map((l) => (
              <Link
                className="flex flex-wrap justify-between gap-2 p-4 text-sm hover:bg-muted"
                key={l.id}
                href={'/leads/' + l.id}
              >
                <strong>
                  {l.first_name} {l.last_name}
                </strong>
                <span>Archived {new Date(l.archived_at!).toLocaleDateString()} · View record</span>
              </Link>
            ))}
            {!leads.length && <p className="p-6 text-sm">No archived leads match these filters.</p>}
          </div>
        ) : viewMode === 'kanban' ? (
          <LeadKanban
            leads={visibleLeads}
            onStageChange={handleStageChange}
            onBookLead={handleOpenBooking}
          />
        ) : (
          <LeadTable
            leads={visibleLeads}
            onStageChange={handleStageChange}
            onBookLead={handleOpenBooking}
          />
        )}
      </div>

      {more && !failure && (
        <Button
          className="mx-auto mt-4 flex"
          variant="outline"
          disabled={busy}
          onClick={() => fetchPage(leads.length)}
        >
          Load more leads
        </Button>
      )}
      {lost && (
        <LeadModal
          isOpen
          initial={lost}
          markLost
          onClose={() => setLost(undefined)}
          onSuccess={() => loadLeads()}
        />
      )}
      {/* Modals */}
      <LeadModal
        isOpen={isLeadModalOpen}
        onClose={() => setIsLeadModalOpen(false)}
        onSuccess={() => loadLeads()}
      />

      <BookingModal
        isOpen={isBookingModalOpen}
        onClose={() => {
          setIsBookingModalOpen(false);
          setActiveLeadForBooking(null);
        }}
        defaultLeadId={activeLeadForBooking?.id}
        onBookingSuccess={() => loadLeads()}
      />
    </DashboardShell>
  );
}
