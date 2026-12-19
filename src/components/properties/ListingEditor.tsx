'use client';

import { useEffect, useState } from 'react';
import { MediaPicker } from './UnitMedia';
import { saveWithMedia, type MediaItem } from '@/lib/unit-upload';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { createClient } from '@/lib/supabase/client';
import { isNodeApiMode } from '@/lib/api/client';
import { nodeApi } from '@/lib/api';
import type { PropertyUnit } from '@/lib/types/crm';

export type Rep = { project_id: string; rep_id: string; rep_name: string };
type Props = {
  id: string;
  close: () => void;
  saved: () => void;
  locate: (unit: PropertyUnit) => void;
};

export function ListingEditor({ id, close, saved, locate }: Props) {
  const [unit, setUnit] = useState<PropertyUnit>();
  const [reps, setReps] = useState<Rep[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [progress, setProgress] = useState('');
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const client = createClient();
    async function load() {
      if (isNodeApiMode()) {
        const [units, buildings, repsList] = await Promise.all([
          nodeApi.projects.listUnits(),
          nodeApi.projects.listBuildings(),
          nodeApi.team.listReps(),
        ]);
        const found = units.find((u) => u.id === id);
        if (!found) throw Error();
        const building = buildings.find((b) => b.id === found.building_id);
        if (controller.signal.aborted) return;
        setUnit({ ...found, building });
        setMedia(found.media ?? []);
        setStatus(found.status);
        setReps(
          (repsList as Array<{ id: string; full_name: string }>).map((r) => ({
            id: r.id,
            full_name: r.full_name,
            project_id: building?.project_id ?? '',
          })),
        );
        return;
      }
      if (!client) throw Error();
      const [record, team] = await Promise.all([
        client
          .from('units')
          .select('*,building:buildings(*,project:projects(*)),unit_locations(currency)')
          .eq('id', id)
          .abortSignal(controller.signal)
          .single(),
        client.rpc('listing_reps').abortSignal(controller.signal),
      ]);
      if (record.error || team.error) throw Error();
      if (controller.signal.aborted) return;
      setUnit(record.data);
      setMedia(record.data.media ?? []);
      setStatus(record.data.status);
      setReps(team.data.filter((rep: Rep) => rep.project_id === record.data.building.project_id));
    }
    load().catch(() => {
      if (!controller.signal.aborted)
        setError('Cannot load this listing. Check your access and try again.');
    });
    return () => controller.abort();
  }, [id]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const client = isNodeApiMode() ? null : createClient();
    if ((!isNodeApiMode() && !client) || !unit) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      await saveWithMedia(
        media,
        unit.media ?? [],
        unit.building!.project_id,
        setProgress,
        async (files) => {
          const changed = files.join() !== (unit.media ?? []).join();
          if (isNodeApiMode()) {
            const updated = await nodeApi.projects.editListing(id, {
              expected_updated_at: unit.updated_at,
              listing_name: String(data.get('title')).trim(),
              price: Number(data.get('price')),
              assigned_to: data.get('rep') || null,
            });
            if (changed) {
              await nodeApi.projects.editMedia(id, updated.updated_at, files);
            }
            return;
          }
          const { error } = await client!.rpc(changed ? 'edit_listing_media' : 'edit_listing', {
            ...(changed ? { files } : {}),
            target: id,
            expected: unit.updated_at,
            title: String(data.get('title')).trim(),
            amount: Number(data.get('price')),
            availability: status,
            rep: data.get('rep') || null,
          });
          if (error)
            throw Error(
              error.code === 'P0001'
                ? error.message
                : 'Unable to save. Check your connection and editing access.',
            );
        },
      );
      toast.success('Listing updated.');
      saved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save. Check your connection.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit listing</DialogTitle>
          <DialogDescription>
            {unit
              ? [unit.building?.project?.name, unit.building?.name, unit.unit_number]
                  .filter(Boolean)
                  .join(' · ')
              : 'Loading listing…'}
          </DialogDescription>
        </DialogHeader>
        {unit && (
          <form onSubmit={save} onChange={() => setDirty(true)} className="min-w-0 space-y-4 text-xs">
            <fieldset disabled={busy} className="min-w-0 space-y-4">
              <label className="block font-medium">
                Listing name
                <Input
                  name="title"
                  className="mt-1"
                  maxLength={120}
                  defaultValue={unit.listing_name ?? ''}
                  placeholder={unit.unit_number}
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="font-medium">
                  Price ({unit.unit_locations?.currency ?? 'USD'})
                  <Input
                    name="price"
                    className="mt-1"
                    type="number"
                    min="0.01"
                    max="999999999999.99"
                    step="0.01"
                    required
                    defaultValue={unit.price}
                  />
                </label>
                <label className="font-medium">
                  Status
                  <select
                    className="mt-1 block h-9 w-full rounded-lg border bg-card px-2"
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                  >
                    <option>Available</option>
                    <option>Booked</option>
                  </select>
                </label>
              </div>
              {status !== unit.status && (
                <p className="text-muted-foreground">
                  {status === 'Booked'
                    ? 'This marks the unit as booked externally. Use Book to record a buyer and payment.'
                    : 'A confirmed CRM booking prevents reopening this unit.'}
                </p>
              )}
              <label className="block font-medium">
                Sales representative
                <select
                  className="mt-1 block h-9 w-full rounded-lg border bg-card px-2"
                  name="rep"
                  defaultValue={unit.assigned_to ?? ''}
                >
                  <option value="">Unassigned · admins only</option>
                  {unit.assigned_to && !reps.some((r) => r.rep_id === unit.assigned_to) && (
                    <option value={unit.assigned_to}>Previous assignee · reassign required</option>
                  )}
                  {reps.map((r) => (
                    <option key={r.rep_id} value={r.rep_id}>
                      {r.rep_name}
                    </option>
                  ))}
                </select>
              </label>
              <p className="text-muted-foreground">
                {reps.length
                  ? 'Only the assigned representative can see this unit alongside project admins.'
                  : 'No sales representatives have access to this project yet.'}
              </p>
              <MediaPicker
                items={media}
                busy={busy}
                progress={progress}
                change={(items) => {
                  setMedia(items);
                  setDirty(true);
                }}
              />
            </fieldset>
            <Button
              type="button"
              variant="outline"
              disabled={busy || dirty}
              onClick={() => locate(unit)}
            >
              Edit location and external links
            </Button>
            {dirty && <p className="text-muted-foreground">Save changes before editing the location.</p>}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={busy} onClick={close}>
                Cancel
              </Button>
              <Button disabled={busy || !dirty} type="submit">
                {busy ? 'Saving…' : 'Save changes'}
              </Button>
            </DialogFooter>
          </form>
        )}
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
