'use client';

import { useEffect, useState } from 'react';
import { Lead, LeadPriority, LeadStage, LeadSource, LEAD_STAGES, Profile } from '@/lib/types/crm';
import { crmService } from '@/lib/crm-service';
import { leadSources } from '@/lib/lead-csv';
import { useLive } from '@/lib/live';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { toast } from 'sonner';
import { UserPlus } from 'lucide-react';

interface LeadModalProps {
  initial?: Lead;
  markLost?: boolean;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (lead: Lead) => void;
}

const types = ['Studio', '1BHK', '2BHK', '3BHK', '4BHK', 'Penthouse', 'Villa'];
const autoAssign = 'Auto-assign to sales team';

function Choice({
  label,
  value,
  options,
  change,
  disabled = false,
}: {
  label: string;
  value: string;
  options: (string | Profile)[];
  change: (value: string) => void;
  disabled?: boolean;
}) {
  const items = options.map((p) =>
    typeof p === 'string' ? { value: p, label: p } : { value: p.id, label: p.full_name },
  );
  const id = 'lead-' + label.replaceAll(' ', '-');
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select items={items} value={value} disabled={disabled} onValueChange={(v) => v && change(v)}>
        <SelectTrigger id={id} className="w-full min-w-0 bg-background px-3 data-[size=default]:h-9">
          <span className="min-w-0 flex-1 truncate text-left">
            {items.find((i) => i.value === value)?.label}
          </span>
        </SelectTrigger>
        <SelectContent
          align="start"
          alignItemWithTrigger={false}
          className="min-w-0 rounded-xl shadow-lg"
        >
          {items.map((i) => (
            <SelectItem
              key={i.value}
              value={i.value}
              className="min-h-9 rounded-lg px-3 pr-8 text-sm data-highlighted:bg-primary/10 [&>span]:min-w-0 [&>span]:shrink"
            >
              <span className="whitespace-normal wrap-anywhere">{i.label}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function Field({
  name,
  label,
  type = 'text',
  placeholder,
  required = false,
  initial,
}: {
  name: string;
  label: string;
  type?: string;
  placeholder?: string;
  required?: boolean;
  initial?: string | number | null;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={'lead-' + name}>
        {label}
        {required && (
          <span aria-hidden className="text-primary">
            *
          </span>
        )}
      </Label>
      <Input
        className="h-9 w-full min-w-0 bg-background"
        defaultValue={initial ?? ''}
        id={'lead-' + name}
        name={name}
        type={type}
        required={required}
        placeholder={placeholder}
        {...(type === 'number' ? { min: 0, max: 999999999999.99, step: 0.01 } : {})}
      />
    </div>
  );
}

export function LeadModal(props: LeadModalProps) {
  return props.isOpen ? <LeadForm {...props} /> : null;
}

function LeadForm({ onClose, onSuccess, initial, markLost }: LeadModalProps) {
  const user = crmService.getCurrentUser();
  const admin = user.role === 'admin';
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [chosenOwner, setAssigned] = useState<string>();
  const roster = useLive('roster');
  const reps = profiles.filter((p) => p.role === 'sales_rep' && p.id !== user.id &&
    'projects' in p && Array.isArray(p.projects) && p.projects.length > 0 &&
    'verified' in p && p.verified === true);
  const canRotate = admin && !initial && reps.length >= 2;
  const defaultOwner = initial
    ? (initial.assigned_to ?? 'Unassigned')
    : canRotate ? autoAssign : (reps[0]?.id ?? user.id);
  const assigned = chosenOwner === autoAssign && !canRotate ? defaultOwner : (chosenOwner ?? defaultOwner);
  const unavailable = admin && assigned !== user.id && assigned !== 'Unassigned' &&
    assigned !== autoAssign && !reps.some((p) => p.id === assigned);
  const [source, setSource] = useState<LeadSource>(initial?.source ?? 'Website');
  const [stage, setStage] = useState<LeadStage>(markLost ? 'Lost' : (initial?.stage ?? 'New'));
  const [property, setProperty] = useState(initial?.preferred_type ?? 'No preference');
  const [currency, setCurrency] = useState(initial?.budget_currency ?? 'USD');
  const [purpose, setPurpose] = useState(initial?.purpose ?? 'Any');
  const [priority, setPriority] = useState<LeadPriority>(initial?.priority ?? 'Warm');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!admin) return;
    let active = true;
    crmService.getAllProfiles()
      .then((members) => {
        if (active) setProfiles(members.some((p) => p.id === user.id && p.role === 'admin') ? members : []);
      })
      .catch(() => {
        if (active) setProfiles([]);
      });
    return () => { active = false; };
  }, [admin, user.id, roster]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (unavailable) return setError('Choose an available owner from your team.');
    const form = new FormData(event.currentTarget);
    const read = (key: string) => String(form.get(key) ?? '').trim();
    if (!read('first') || !read('last') || !read('phone'))
      return setError('Enter a first name, last name and phone number.');
    if (read('max') && Number(read('max')) < Number(read('min')))
      return setError('Maximum budget must be at least the minimum.');
    if (stage === 'Lost' && !read('reason')) return setError('Enter the reason this lead was lost.');
    setBusy(true);
    setError('');
    let lead: Lead;
    try {
      const fields = {
        first_name: read('first'),
        last_name: read('last'),
        phone: read('phone'),
        email: read('email') || null,
        budget_min: Number(read('min')),
        budget_max: Number(read('max')),
        preferred_type: property === 'No preference' ? null : property,
        source,
        stage,
        ...(initial?.budget_currency ||
        currency !== 'USD' ||
        purpose !== 'Any' ||
        ['city', 'locality', 'beds', 'baths', 'area'].some((k) => read(k))
          ? {
              budget_currency: currency,
              desired_city: read('city') || null,
              locality: read('locality') || null,
              purpose: purpose === 'Any' ? null : purpose,
              min_beds: read('beds') ? Number(read('beds')) : null,
              min_baths: read('baths') ? Number(read('baths')) : null,
              min_area: read('area') ? Number(read('area')) : null,
            }
          : {}),
        priority,
        lost_reason: stage === 'Lost' ? read('reason') : null,
        assigned_to: assigned === 'Unassigned' ? null : assigned === autoAssign ? 'Round robin' : assigned,
      };
      lead = initial ? await crmService.editLead(initial, fields) : await crmService.createLead(fields);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save lead.');
      setBusy(false);
      return;
    }
    toast.success(initial ? 'Lead updated' : 'Lead created');
    onClose();
    onSuccess?.(lead);
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        showCloseButton={!busy}
        className="flex max-h-[calc(100dvh-1.5rem)] w-[calc(100vw-1.5rem)] min-w-0 max-w-[640px] flex-col gap-0 overflow-hidden rounded-2xl bg-card p-0 sm:max-w-[640px] sm:p-0"
      >
        <DialogHeader className="shrink-0 gap-1 border-b px-4 py-3 pr-10 text-left sm:px-6 sm:py-4">
          <DialogTitle className="flex items-center gap-2 text-lg font-semibold">
            <UserPlus className="size-5 text-primary" />
            {initial ? 'Edit lead' : 'Add new lead'}
          </DialogTitle>
          <DialogDescription className="text-xs">Fields marked * are required.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex min-h-0 min-w-0 flex-col">
          <div className="min-h-0 space-y-4 overflow-x-hidden overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
            <div className="grid grid-cols-2 gap-3">
              <Field initial={initial?.first_name} name="first" label="First name" required />
              <Field initial={initial?.last_name} name="last" label="Last name" required />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field initial={initial?.phone} name="phone" label="Phone" type="tel" required />
              <Field
                initial={initial?.email}
                name="email"
                label="Email"
                type="email"
                placeholder="Optional"
              />
            </div>
            <div className="grid grid-cols-2 gap-3 border-t pt-4">
              <Choice
                label="Currency"
                value={currency}
                options={['USD', 'PKR', 'AED', 'GBP', 'EUR']}
                change={setCurrency}
              />
              <Choice
                label="Purpose"
                value={purpose}
                options={['Any', 'Sale', 'Rent']}
                change={setPurpose}
              />
              <Field
                initial={initial?.budget_min || ''}
                name="min"
                label="Min budget"
                type="number"
                placeholder="No minimum"
              />
              <Field
                initial={initial?.budget_max || ''}
                name="max"
                label="Max budget"
                type="number"
                placeholder="No maximum"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Choice
                label="Property type"
                value={property}
                options={['No preference', ...types]}
                change={setProperty}
              />
              <Choice
                label="Lead source"
                value={source}
                options={leadSources}
                change={(v) => setSource(v as LeadSource)}
              />
              <Choice
                label="Pipeline stage"
                value={stage}
                options={LEAD_STAGES}
                change={(v) => setStage(v as LeadStage)}
              />
              <Choice
                label="Assigned to"
                value={assigned}
                options={[
                  ...(canRotate ? [autoAssign] : []),
                  { ...user, full_name: admin ? 'You · Director' : 'You · Sales rep' },
                  ...reps.map((p) => ({ ...p, full_name: p.full_name + ' · Sales rep' })),
                  ...(unavailable ? [{ ...user, id: assigned, full_name: 'Owner unavailable' }] : []),
                  'Unassigned',
                ]}
                disabled={!admin}
                change={setAssigned}
              />
              <Choice
                label="Priority"
                value={priority}
                options={['Hot', 'Warm', 'Cold']}
                change={(v) => setPriority(v as LeadPriority)}
              />
              <Field
                name="city"
                label="Preferred city"
                initial={initial?.desired_city}
                placeholder="Any city"
              />
              <Field
                name="locality"
                label="Preferred locality"
                initial={initial?.locality}
                placeholder="Any locality"
              />
              {stage === 'Lost' && (
                <Field
                  name="reason"
                  label="Lost reason"
                  required
                  initial={initial?.lost_reason}
                  placeholder="Why did the client decline?"
                />
              )}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(['beds', 'baths', 'area'] as const).map((name, i) => (
                <label className="min-w-0 text-xs font-medium" key={name}>
                  {['Min beds', 'Min baths', 'Min sqft'][i]}
                  <Input
                    className="mt-1"
                    name={name}
                    type="number"
                    min={i === 2 ? 1 : 0}
                    max={i === 2 ? 100000000 : 100}
                    step={1}
                    defaultValue={
                      initial?.[('min_' + name) as 'min_area' | 'min_baths' | 'min_beds'] ?? ''
                    }
                    placeholder="Any"
                  />
                </label>
              ))}
            </div>
          </div>
          <div className="shrink-0 border-t bg-muted/30 px-4 py-3 sm:px-6">
            {error && (
              <p role="alert" className="mb-2 text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? 'Saving…' : initial ? 'Save changes' : 'Create lead'}
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
