'use client';
import { useLive } from '@/lib/live';

import {formatLeadBudget} from '@/lib/lead-budget';
import { money } from '@/lib/booking-report';
import React, { useState, useEffect } from 'react';
import { PropertyUnit, Lead } from '@/lib/types/crm';
import { crmService } from '@/lib/crm-service';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { toast } from 'sonner';
import { AlertCircle, CheckCircle, ShieldAlert, BookmarkCheck, Building2, User } from 'lucide-react';

interface BookingModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultLeadId?: string;
  defaultUnitId?: string;
  onBookingSuccess?: () => void;
}

export function BookingModal(props: BookingModalProps) {
  return props.isOpen ? <BookingForm {...props} /> : null;
}

function BookingForm({
  isOpen,
  onClose,
  defaultLeadId,
  defaultUnitId,
  onBookingSuccess,
}: BookingModalProps) {
  const live = useLive('bookings');
  const [leads, setLeads] = useState<Lead[]>([]);
  const [availableUnits, setAvailableUnits] = useState<PropertyUnit[]>([]);
  const [selectedLeadId, setSelectedLeadId] = useState<string>(defaultLeadId || '');
  const [selectedUnitId, setSelectedUnitId] = useState<string>(defaultUnitId || '');
  const [bookingAmount, setBookingAmount] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [conflictError, setConflictError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    Promise.all([crmService.getLeads(), crmService.getUnits({ status: 'Available' })]).then(
      ([allLeads, units]) => {
        if (!active) return;
        const eligible = allLeads.filter(
          (l) => (l.stage !== 'Booked' && l.stage !== 'Lost') || l.id === defaultLeadId,
        );
        setLeads(eligible);
        setAvailableUnits(units);
      },
    );
    return () => {
      active = false;
    };
  }, [isOpen, defaultLeadId, live]);

  const handleUnitChange = (unitId: string) => {
    setSelectedUnitId(unitId);
    setBookingAmount('');
    setConflictError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLeadId || !selectedUnitId) {
      toast.error('Please select both a lead and a property unit.');
      return;
    }

    const amountNum = parseFloat(bookingAmount);
    if (!currentUnit || !currentLead) {
      toast.error('Choose an available unit and an accessible lead.');
      return;
    }
    if (!Number.isFinite(amountNum) || amountNum <= 0 || amountNum > currentUnit.price) {
      toast.error('Enter a positive token within the unit price.');
      return;
    }

    setLoading(true);
    setConflictError(null);

    try {
      const res = await crmService.bookPropertyUnit({
        leadId: selectedLeadId,
        unitId: selectedUnitId,
        bookingAmount: amountNum,
        notes,
      });

      toast.success(res.message, {
        icon: <CheckCircle className="h-5 w-5 text-emerald-600" />,
        duration: 5000,
      });

      if (onBookingSuccess) onBookingSuccess();
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to confirm booking';
      setConflictError(msg);
      toast.error(msg, {
        icon: <AlertCircle className="h-5 w-5 text-rose-600" />,
        duration: 6000,
      });
      // Refresh available units list to remove the conflicting unit
      const refreshedUnits = await crmService.getUnits({ status: 'Available' });
      setAvailableUnits(refreshedUnits);
    } finally {
      setLoading(false);
    }
  };

  const currentUnit = availableUnits.find((u) => u.id === selectedUnitId);
  const currentLead = leads.find((l) => l.id === selectedLeadId);
  const getLeadLabel = (lead: Lead) =>
    `${lead.first_name} ${lead.last_name} (${lead.phone}) - ${lead.preferred_type || 'Any Unit'}`;
  const getUnitLabel = (unit: PropertyUnit) => {
    const projectName = unit.building?.project?.name;
    const buildingName = unit.building?.name;
    const locationLabel = [projectName, buildingName].filter(Boolean).join(' / ');

    return [
      `${unit.unit_number} (${unit.type})`,
      locationLabel,
      money(unit.price, unit.unit_locations?.currency),
    ]
      .filter(Boolean)
      .join(' - ');
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !loading && onClose()}>
      <DialogContent className="sm:max-w-[540px] w-[calc(100vw-2rem)] max-h-[90dvh] overflow-y-auto p-4 sm:p-6 bg-card text-card-foreground border-border">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="flex shrink-0 h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
              <BookmarkCheck className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-xl font-bold text-foreground">
                Confirm Property Booking
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Assign unit to customer and finalize reservation details.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {conflictError && (
          <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/60 p-4 text-sm text-rose-800 dark:text-rose-300 flex items-start gap-3">
            <ShieldAlert className="h-5 w-5 text-rose-600 mt-0.5 shrink-0" />
            <div>
              <h4 className="font-semibold">Unit Unavailable</h4>
              <p className="text-xs text-rose-700 dark:text-rose-300 mt-1">{conflictError}</p>
              <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">
                This unit was recently reserved by another consultant. Please select an available unit
                below.
              </p>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          {/* Lead Selection */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              <User className="h-3.5 w-3.5 text-muted-foreground" />
              Select Customer / Lead
            </Label>
            <Select value={selectedLeadId} onValueChange={(val) => val && setSelectedLeadId(val)}>
              <SelectTrigger aria-label="Customer or lead" className="w-full min-w-0 bg-muted/50 data-[size=default]:h-auto min-h-9 whitespace-normal">
                <span className="min-w-0 text-left">
                  {currentLead ? getLeadLabel(currentLead) : 'Choose a lead...'}
                </span>
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                {leads.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {getLeadLabel(l)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {currentLead && (
              <div className="text-[11px] text-muted-foreground flex flex-wrap items-center justify-between gap-x-2 px-1">
                <span>
                  Budget {formatLeadBudget(currentLead)}
                </span>
                <span>
                  Current Stage: <strong>{currentLead.stage}</strong>
                </span>
              </div>
            )}
          </div>

          {/* Unit Selection */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
              Select Available Unit
            </Label>
            <Select value={selectedUnitId} onValueChange={(val) => val && handleUnitChange(val)}>
              <SelectTrigger aria-label="Available unit" className="w-full min-w-0 bg-muted/50 data-[size=default]:h-auto min-h-9 whitespace-normal">
                <span className="min-w-0 text-left">
                  {currentUnit ? getUnitLabel(currentUnit) : 'Choose an available unit...'}
                </span>
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false} className="max-h-60">
                {availableUnits.map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {getUnitLabel(u)} [{u.area_sqft} sqft, Flr {u.floor}]
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {currentUnit && (
              <div className="p-3 bg-muted/50 rounded-lg border border-border/80 text-xs space-y-1">
                <div className="flex flex-wrap gap-x-2 justify-between font-medium text-foreground">
                  <span>Unit Price:</span>
                  <span className="text-sm font-bold text-primary">
                    {money(currentUnit.price, currentUnit.unit_locations?.currency)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-x-2 justify-between text-muted-foreground text-[11px]">
                  <span>Layout & Floor:</span>
                  <span>
                    {currentUnit.type} • Floor {currentUnit.floor} ({currentUnit.area_sqft} sqft)
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Token Amount */}
          <div className="space-y-1.5">
            <Label htmlFor="tokenAmount" className="text-xs font-semibold text-foreground">
              Booking token ({currentUnit?.unit_locations?.currency ?? 'USD'})
            </Label>
            <Input
              id="tokenAmount"
              type="number"
              min="0.01"
              max={currentUnit?.price}
              step="0.01"
              value={bookingAmount}
              onChange={(e) => setBookingAmount(e.target.value)}
              placeholder="e.g. 25000"
              required
              className="bg-muted/50"
            />
          </div>

          {/* Notes */}
          <div className="space-y-1.5">
            <Label htmlFor="bookingNotes" className="text-xs font-semibold text-foreground">
              Booking Agreement Notes
            </Label>
            <Input
              id="bookingNotes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Payment mode, receipt #, special terms..."
              className="bg-muted/50"
            />
          </div>

          <DialogFooter className="sm:items-center">
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={loading || !currentLead || !currentUnit}
              className="bg-primary hover:bg-primary/90 text-primary-foreground flex items-center gap-2"
            >
              {loading ? 'Confirming Booking...' : 'Confirm & Reserve Unit'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
