'use client';
import { useLive } from '@/lib/live';
import { can } from '@/lib/permissions';

import React, { useState, useEffect, useCallback } from 'react';
import { DashboardMetrics, LEAD_STAGES, LeadStage } from '@/lib/types/crm';
import { crmService } from '@/lib/crm-service';
import { DashboardShell } from '@/components/layout/DashboardShell';
import { money } from '@/lib/booking-report';
import { BookingModal } from '@/components/bookings/BookingModal';
import { LeadModal } from '@/components/leads/LeadModal';
import { StageBadge } from '@/components/leads/StageBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  Users,
  Building2,
  Calendar,
  DollarSign,
  Clock,
  Plus,
  ArrowUpRight,
  TrendingUp,
  ChevronRight,
  BookmarkCheck,
} from 'lucide-react';
import Link from 'next/link';

const STAGE_CONFIG: Record<LeadStage, { stroke: string; bg: string; text: string; label: string }> =
  {
    New: {
      stroke: '#0284c7',
      bg: 'bg-sky-500',
      text: 'text-sky-600 dark:text-sky-400',
      label: 'New',
    },
    Contacted: {
      stroke: '#005163',
      bg: 'bg-[#005163]',
      text: 'text-[#005163] dark:text-[#197a91]',
      label: 'Contacted',
    },
    'Site Visit': {
      stroke: '#3b4876',
      bg: 'bg-[#3b4876]',
      text: 'text-[#3b4876] dark:text-[#a5b4fc]',
      label: 'Site Visit',
    },
    Interested: {
      stroke: '#d97706',
      bg: 'bg-amber-500',
      text: 'text-amber-600 dark:text-amber-400',
      label: 'Interested',
    },
    Negotiation: {
      stroke: '#ea580c',
      bg: 'bg-orange-500',
      text: 'text-orange-600 dark:text-orange-400',
      label: 'Negotiation',
    },
    Booked: {
      stroke: '#059669',
      bg: 'bg-emerald-600',
      text: 'text-emerald-600 dark:text-emerald-400',
      label: 'Booked',
    },
    Lost: {
      stroke: '#64748b',
      bg: 'bg-slate-500',
      text: 'text-slate-500 dark:text-slate-400',
      label: 'Lost',
    },
  };

export default function DashboardPage() {
  const live = useLive('overview');
  const [failed, setFailed] = useState(false);
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [isLeadModalOpen, setIsLeadModalOpen] = useState(false);
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);
  const [selectedPipelineStage, setSelectedPipelineStage] = useState<LeadStage>('New');

  const loadDashboard = useCallback(async () => {
    setFailed(false);
    try {
      setMetrics(await crmService.getDashboardMetrics());
    } catch {
      setMetrics(null);
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(loadDashboard);

    const handleUserChange = () => loadDashboard();
    window.addEventListener('crm-user-changed', handleUserChange);
    window.addEventListener('crm-data-reset', handleUserChange);
    return () => {
      window.removeEventListener('crm-user-changed', handleUserChange);
      window.removeEventListener('crm-data-reset', handleUserChange);
    };
  }, [loadDashboard, live]);

  if (!metrics) {
    return (
      <DashboardShell>
        <div className="flex items-center justify-center h-64">
          {failed ? (
            <div role="alert" className="space-y-3 text-center text-sm">
              <p>Dashboard unavailable. Check your connection and reporting access.</p>
              <Button variant="outline" onClick={loadDashboard}>
                Retry
              </Button>
            </div>
          ) : (
            <p className="text-muted-foreground text-sm">Loading dashboard analytics...</p>
          )}
        </div>
      </DashboardShell>
    );
  }

  const currentUser = crmService.getCurrentUser();
  const starting =
    metrics.totalLeads === 0 &&
    metrics.availableUnits === 0 &&
    metrics.bookedUnits === 0 &&
    !metrics.reportingSetupRequired;
  const director = currentUser?.role === 'admin';
  const conversionRate =
    metrics.totalLeads > 0 ? ((metrics.bookedLeads / metrics.totalLeads) * 100).toFixed(1) : '0';
  const selectedStageCount = metrics.leadsByStage[selectedPipelineStage] || 0;
  const selectedStagePercentage =
    metrics.totalLeads > 0 ? (selectedStageCount / metrics.totalLeads) * 100 : 0;
  const peakStageCount = Math.max(
    ...LEAD_STAGES.map((stage) => metrics.leadsByStage[stage] || 0),
    1,
  );

  const pieSlices = LEAD_STAGES.map((stage, index) => {
    const preceding = LEAD_STAGES.slice(0, index).reduce(
      (sum, key) => sum + (metrics.leadsByStage[key] || 0),
      0,
    );
    const count = metrics.leadsByStage[stage] || 0;
    const percentage = metrics.totalLeads > 0 ? (count / metrics.totalLeads) * 100 : 0;
    const strokeDasharray = `${(percentage / 100) * 238.76} 238.76`;
    const strokeDashoffset = metrics.totalLeads ? -(preceding / metrics.totalLeads) * 238.76 : 0;
    return {
      stage,
      count,
      percentage,
      strokeDasharray,
      strokeDashoffset,
      config: STAGE_CONFIG[stage],
    };
  }).filter((s) => s.count > 0);

  return (
    <DashboardShell title="Sales & Portfolio Overview" subtitle="Your deals, perfectly organized.">
      <div className="space-y-5 sm:space-y-7">
        {metrics.reportingSetupRequired && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 text-sm"
          >
            <div>
              <p className="font-semibold">Booking reports are awaiting setup</p>
              <p className="text-muted-foreground">
                {currentUser?.role === 'admin'
                  ? 'Check the reporting service, then refresh.'
                  : 'Your administrator needs to finish booking report setup.'}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={loadDashboard}>
              Refresh reports
            </Button>
          </div>
        )}
        {/* Page Title & Main Actions Row */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              {starting ? 'Welcome' : 'Welcome back'}
              {currentUser?.full_name ? ', ' + currentUser.full_name.split(' ')[0] : ''}
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {starting ? (
                director ? (
                  'Start with a property, a lead or your team. You can finish setup later.'
                ) : (
                  'Your assigned leads and properties will appear here. Ask your director if anything is missing.'
                )
              ) : !metrics.followUpsUnavailable && metrics.followUpsToday > 0 ? (
                <Link className="font-semibold text-primary hover:underline" href="/follow-ups">
                  Review {metrics.followUpsToday}{' '}
                  {metrics.followUpsToday === 1 ? 'follow-up' : 'follow-ups'} due today →
                </Link>
              ) : (
                'Review your leads, available units and bookings.'
              )}
            </p>
          </div>

          {/* Action Buttons: Add Lead & Book Unit */}
          <div className="flex items-center gap-2.5 shrink-0 flex-wrap sm:flex-nowrap">
            {can('create') && (
              <Button
                variant="outline"
                onClick={() => setIsLeadModalOpen(true)}
                className="h-10 rounded-full px-4 sm:px-5 text-sm font-medium flex-1 sm:flex-none items-center justify-center gap-2 shadow-2xs hover:bg-muted cursor-pointer transition-colors flex"
              >
                <Plus className="h-4 w-4" />
                Add Lead
              </Button>
            )}
            {can('book') && !starting && (
              <Button
                onClick={() => setIsBookingModalOpen(true)}
                className="h-10 rounded-full px-4 sm:px-5 text-sm font-semibold bg-primary hover:bg-primary/90 text-primary-foreground flex-1 sm:flex-none items-center justify-center gap-2 shadow-xs cursor-pointer transition-colors flex"
              >
                <BookmarkCheck className="h-4 w-4" />
                Book Unit
              </Button>
            )}
          </div>
        </div>

        {starting && (
          <section aria-label="Get started" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(director
              ? [
                  [
                    '/properties',
                    'Add a property',
                    'Create a property first, then add its units and prices.',
                  ],
                  [
                    '/team',
                    'Invite your team',
                    'Create a personal invite and approve project access.',
                  ],
                  [
                    '/company',
                    'Set up your company',
                    'Save your logo, contact details and team sign-in link.',
                  ],
                ]
              : [
                  [
                    '/leads',
                    'Find your leads',
                    'Open a buyer to see their history and next steps.',
                  ],
                  [
                    '/properties',
                    'Browse your listings',
                    'Check prices and availability for units assigned to you.',
                  ],
                  [
                    '/profile',
                    'Check your account',
                    'Update your contact details and secure your sign-in.',
                  ],
                ]
            ).map(([href, title, hint]) => (
              <Link
                key={href}
                href={href}
                prefetch={false}
                className="rounded-2xl border bg-card p-5 hover:border-primary/50"
              >
                <h3 className="flex items-center justify-between gap-2 font-semibold text-primary">
                  {title}
                  <ArrowUpRight className="size-4 shrink-0" />
                </h3>
                <p className="mt-2 text-sm text-muted-foreground">{hint}</p>
              </Link>
            ))}
          </section>
        )}
        {/* 4 Signature Metric Cards */}
        <div className="grid gap-3.5 sm:gap-4 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
          {/* Total Revenue */}
          <Card className="shadow-xs border-border/80 bg-card hover:border-primary/40 transition-colors">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-semibold uppercase tracking-wider text-foreground/80">
                Confirmed booking tokens
              </CardTitle>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <DollarSign className="h-4 w-4" />
              </span>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tracking-tight text-foreground">
                {metrics.bookingTotals.length
                  ? metrics.bookingTotals.map((t) => (
                      <div className="break-words text-xl tabular-nums" key={t.currency}>
                        {money(t.tokens, t.currency)}
                      </div>
                    ))
                  : '—'}
                {metrics.bookingTotals.some((t) => t.estimated) && (
                  <p className="text-xs font-normal text-muted-foreground">
                    Includes inferred currencies for older bookings.
                  </p>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1 font-medium">
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold inline-flex items-center">
                  <TrendingUp className="h-3 w-3 mr-0.5" /> {conversionRate}%
                </span>{' '}
                overall pipeline conversion
              </p>
            </CardContent>
          </Card>

          {/* Active Leads */}
          <Card className="shadow-xs border-border/80 bg-card hover:border-primary/40 transition-colors">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-semibold uppercase tracking-wider text-foreground/80">
                Active Inquiries
              </CardTitle>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Users className="h-4 w-4" />
              </span>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tracking-tight text-foreground">
                {metrics.activeLeads} Leads
              </div>
              <p className="text-xs text-muted-foreground mt-1 font-medium">
                {metrics.totalLeads} total records in pipeline
              </p>
            </CardContent>
          </Card>

          {/* Available Units */}
          <Card className="shadow-xs border-border/80 bg-card hover:border-primary/40 transition-colors">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-semibold uppercase tracking-wider text-foreground/80">
                Available Inventory
              </CardTitle>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Building2 className="h-4 w-4" />
              </span>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tracking-tight text-foreground">
                {metrics.availableUnits} Units
              </div>
              <p className="text-xs text-muted-foreground mt-1 font-medium">
                {metrics.bookedUnits} units marked booked
              </p>
            </CardContent>
          </Card>

          {/* Follow-ups Today */}
          <Card className="shadow-xs border-border/80 bg-card hover:border-primary/40 transition-colors">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs font-semibold uppercase tracking-wider text-foreground/80">
                Follow-Ups Today
              </CardTitle>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Clock className="h-4 w-4" />
              </span>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tracking-tight text-foreground">
                {metrics.followUpsUnavailable ? 'Unavailable' : metrics.followUpsToday + ' Due'}
              </div>
              <p className="text-xs text-muted-foreground font-medium mt-1">
                Requires sales representative action
              </p>
            </CardContent>
          </Card>
        </div>

        {/* 2-Column Section: Pipeline Distribution + Recent Bookings */}
        <div className="grid gap-4 grid-cols-1 lg:grid-cols-7">
          {/* Pipeline Stage Funnel (4 Cols) */}
          <Card className="lg:col-span-4 shadow-2xs overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-sm font-semibold text-foreground">
                  Sales Pipeline Breakdown
                </CardTitle>
                <CardDescription className="text-xs">
                  Distribution of leads across the 7 progression stages.
                </CardDescription>
              </div>
              <Link
                href="/leads"
                className="text-xs font-medium text-primary hover:underline flex items-center gap-1"
              >
                Kanban Board <ArrowUpRight className="h-3 w-3" />
              </Link>
            </CardHeader>
            <CardContent className="pt-2">
              <div className="grid gap-5 grid-cols-1 xl:grid-cols-[1.25fr_0.75fr]">
                <div className="space-y-2.5">
                  {LEAD_STAGES.map((stage, index) => {
                    const count = metrics.leadsByStage[stage] || 0;
                    const totalPercentage =
                      metrics.totalLeads > 0 ? (count / metrics.totalLeads) * 100 : 0;
                    const relativeWidth = Math.max(
                      (count / peakStageCount) * 100,
                      count > 0 ? 12 : 4,
                    );
                    const isSelected = selectedPipelineStage === stage;

                    return (
                      <button
                        key={stage}
                        type="button"
                        onClick={() => setSelectedPipelineStage(stage)}
                        className={`group w-full rounded-2xl border p-3 text-left transition-all ${
                          isSelected
                            ? 'border-primary/40 bg-primary/10 text-foreground ring-1 ring-primary/30 shadow-xs'
                            : 'border-border/60 bg-muted/40 hover:border-primary/30 hover:bg-card'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                                isSelected
                                  ? 'bg-primary text-white shadow-xs'
                                  : 'bg-background text-foreground border border-border'
                              }`}
                            >
                              {index + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-foreground flex items-center gap-2">
                                {stage}
                                <span
                                  className={`h-2 w-2 rounded-full ${STAGE_CONFIG[stage].bg}`}
                                />
                              </p>
                              <p className="text-[11px] text-muted-foreground font-medium">
                                {totalPercentage.toFixed(0)}% of all leads
                              </p>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-lg font-bold leading-none text-foreground">
                              {count}
                            </div>
                            <div className="text-[10px] text-muted-foreground font-medium mt-0.5">
                              Leads
                            </div>
                          </div>
                        </div>

                        <div className="mt-3 h-2 rounded-full overflow-hidden bg-muted">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${STAGE_CONFIG[stage].bg}`}
                            style={{ width: `${relativeWidth}%` }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="rounded-3xl border border-border/70 bg-muted/35 p-5 flex flex-col justify-between">
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">
                          Selected Stage
                        </p>
                        <h3 className="mt-1 text-xl font-bold text-foreground">
                          {selectedPipelineStage}
                        </h3>
                      </div>
                      <span className="rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground">
                        {selectedStagePercentage.toFixed(0)}%
                      </span>
                    </div>

                    <div className="mt-6">
                      <div className="text-5xl font-bold tracking-tight text-foreground">
                        {selectedStageCount}
                      </div>
                      <p className="mt-1 text-sm text-muted-foreground">
                        leads currently in this stage
                      </p>
                    </div>
                  </div>

                  <div className="mt-8 space-y-3">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>Total pipeline</span>
                      <span className="font-semibold text-foreground">
                        {metrics.totalLeads} leads
                      </span>
                    </div>
                    <div className="grid grid-cols-7 gap-1.5">
                      {LEAD_STAGES.map((stage) => {
                        const count = metrics.leadsByStage[stage] || 0;
                        const height = Math.max((count / peakStageCount) * 72, count > 0 ? 18 : 8);

                        return (
                          <button
                            key={stage}
                            type="button"
                            onClick={() => setSelectedPipelineStage(stage)}
                            title={`${stage}: ${count} leads`}
                            className="flex h-20 items-end justify-center rounded-xl bg-background px-1 transition hover:bg-card"
                          >
                            <span
                              className={`w-full rounded-t-full transition-all ${
                                selectedPipelineStage === stage
                                  ? 'bg-primary'
                                  : 'bg-muted-foreground/35'
                              }`}
                              style={{ height }}
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Right Column: Circle Chart (Top) & Recent Bookings (Bottom) */}
          <div className="lg:col-span-3 flex flex-col gap-4 min-w-0">
            {/* Sales Pipeline Circle / Donut Chart */}
            <Card className="shadow-2xs">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <div>
                  <CardTitle className="text-sm font-semibold text-foreground">
                    Pipeline Distribution
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Lead share across active stages.
                  </CardDescription>
                </div>
                <Badge variant="outline" className="text-[10px] font-semibold">
                  {metrics.totalLeads} Total
                </Badge>
              </CardHeader>
              <CardContent className="pt-1">
                {metrics.totalLeads === 0 ? (
                  <p className="text-xs text-muted-foreground italic py-4 text-center">
                    No leads in pipeline yet.
                  </p>
                ) : (
                  <div className="flex flex-col sm:flex-row items-center gap-4">
                    {/* Donut Chart */}
                    <div className="relative h-28 w-28 shrink-0 flex items-center justify-center mx-auto sm:mx-0">
                      <svg className="h-full w-full -rotate-90" viewBox="0 0 100 100">
                        <circle
                          cx="50"
                          cy="50"
                          r={38}
                          fill="transparent"
                          stroke="currentColor"
                          strokeWidth="10"
                          className="text-muted/30"
                        />
                        {pieSlices.map((s) => (
                          <circle
                            key={s.stage}
                            cx="50"
                            cy="50"
                            r={38}
                            fill="transparent"
                            stroke={s.config.stroke}
                            strokeWidth={selectedPipelineStage === s.stage ? 13 : 10}
                            strokeDasharray={s.strokeDasharray}
                            strokeDashoffset={s.strokeDashoffset}
                            className="transition-all duration-300 cursor-pointer"
                            onClick={() => setSelectedPipelineStage(s.stage)}
                          />
                        ))}
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                        <span className="text-xl font-bold tracking-tight text-foreground leading-none">
                          {metrics.totalLeads}
                        </span>
                        <span className="text-[9px] font-medium text-muted-foreground uppercase tracking-wider mt-0.5">
                          Leads
                        </span>
                      </div>
                    </div>

                    {/* Compact Stage Legend */}
                    <div className="flex-1 min-w-0 grid grid-cols-2 gap-x-2 gap-y-1.5">
                      {pieSlices.map((s) => {
                        const isSelected = selectedPipelineStage === s.stage;
                        return (
                          <button
                            key={s.stage}
                            type="button"
                            onClick={() => setSelectedPipelineStage(s.stage)}
                            className={`flex items-center justify-between p-1.5 rounded-lg text-left transition cursor-pointer ${
                              isSelected
                                ? 'bg-muted font-semibold ring-1 ring-border'
                                : 'hover:bg-muted/50'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className="h-2 w-2 rounded-full shrink-0"
                                style={{ backgroundColor: s.config.stroke }}
                              />
                              <span className="text-[11px] text-foreground truncate">
                                {s.stage}
                              </span>
                            </div>
                            <span className="text-[10px] text-muted-foreground ml-1 shrink-0 font-medium">
                              {s.count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Recent Unit Bookings */}
            <Card className="shadow-2xs flex-1 flex flex-col">
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <div>
                  <CardTitle className="text-sm font-semibold text-foreground">
                    Recent Unit Bookings
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Latest confirmed property agreements.
                  </CardDescription>
                </div>
                <Link
                  href="/bookings"
                  className="text-xs font-medium text-primary hover:underline flex items-center gap-1"
                >
                  View all <ArrowUpRight className="h-3 w-3" />
                </Link>
              </CardHeader>
              <CardContent className="flex-1 pt-1">
                {metrics.recentUnavailable ? (
                  <p className="p-5 text-center text-xs text-muted-foreground">
                    Booking history unavailable.
                  </p>
                ) : metrics.recentBookings.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic py-6 text-center">
                    No confirmed bookings yet.
                  </p>
                ) : (
                  <div className="space-y-3.5">
                    {metrics.recentBookings.slice(0, 3).map((b) => (
                      <div key={b.id} className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar className="h-9 w-9 border border-border">
                            <AvatarFallback className="text-xs font-bold bg-muted text-foreground">
                              {b.lead?.first_name?.[0] || 'U'}
                              {b.lead?.last_name?.[0] || 'N'}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-foreground truncate">
                              {b.lead?.first_name} {b.lead?.last_name}
                            </p>
                            <p className="text-[11px] text-muted-foreground truncate">
                              Unit {b.unit?.unit_number} ({b.unit?.type})
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-xs font-bold text-foreground">
                            {b.estimated ? '≈ ' : ''}
                            {money(b.reserved_price ?? b.unit?.price ?? 0, b.currency)}
                          </div>
                          <span className="text-[10px] text-emerald-600 font-medium">
                            Token {money(b.booking_amount, b.currency)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Scheduled Follow-ups Table / Action Center */}
        <Card className="shadow-2xs">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Calendar className="h-4 w-4 text-amber-600" />
                <Link href="/follow-ups" className="hover:underline">
                  Scheduled Client Follow-Ups →
                </Link>
              </CardTitle>
              <CardDescription className="text-xs">
                Appointments, follow-up calls, and site visits scheduled by sales employees.
              </CardDescription>
            </div>
            <Badge
              variant="outline"
              className="text-xs border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300"
            >
              {metrics.followUpsUnavailable
                ? 'Unavailable'
                : metrics.upcomingFollowUps.length + ' Pending Actions'}
            </Badge>
          </CardHeader>
          <CardContent className="p-0">
            {metrics.followUpsUnavailable ? (
              <p className="p-5 text-center text-xs text-muted-foreground">
                Follow-ups unavailable.
              </p>
            ) : metrics.upcomingFollowUps.length === 0 ? (
              <p className="p-6 text-xs text-muted-foreground italic text-center">
                No upcoming follow-ups scheduled.
              </p>
            ) : (
              <div className="divide-y divide-border/60">
                {metrics.upcomingFollowUps.map((item) => (
                  <div
                    key={item.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-muted/30 transition-colors"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        {item.lead ? (
                          <Link
                            href={`/leads/${item.lead.id}`}
                            className="font-bold text-xs text-foreground hover:text-primary transition"
                          >
                            {item.lead.first_name} {item.lead.last_name}
                          </Link>
                        ) : (
                          <span className="font-bold text-xs text-foreground">Prospect</span>
                        )}
                        {item.lead?.stage && <StageBadge stage={item.lead.stage} />}
                      </div>
                      <p className="text-xs text-muted-foreground line-clamp-1">{item.note}</p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded border border-amber-200 dark:border-amber-800">
                        Due:{' '}
                        {item.follow_up_date
                          ? new Date(item.follow_up_date).toLocaleString()
                          : 'Today'}
                      </span>
                      {item.lead && (
                        <Link href={`/leads/${item.lead.id}`}>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs flex items-center gap-1"
                          >
                            Details <ChevronRight className="h-3 w-3" />
                          </Button>
                        </Link>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Modals */}
      <LeadModal
        isOpen={isLeadModalOpen}
        onClose={() => setIsLeadModalOpen(false)}
        onSuccess={() => loadDashboard()}
      />

      <BookingModal
        isOpen={isBookingModalOpen}
        onClose={() => setIsBookingModalOpen(false)}
        onBookingSuccess={() => loadDashboard()}
      />
    </DashboardShell>
  );
}
