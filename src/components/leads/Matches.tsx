'use client';
import { useState, useEffect } from 'react';
import { toast } from 'sonner';
import dynamic from 'next/dynamic';
import { Building2, MapPin, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';
import { isNodeApiMode } from '@/lib/api/client';
import { nodeApi } from '@/lib/api';
import type { Lead } from '@/lib/types/crm';
import type { Listing } from '@/components/properties/map/data';
import { formatLeadBudget } from '@/lib/lead-budget';

const Details = dynamic(
  () => import('@/components/properties/map/PropertyCard').then((m) => m.Details),
  { ssr: false },
);

export function Matches({
  lead,
  edit,
  book,
}: {
  lead: Lead;
  edit: () => void;
  book: (id: string) => void;
}) {
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<Listing[]>();
  const [loadingUnit, setLoadingUnit] = useState('');
  async function showDetails(id: string) {
    setLoadingUnit(id);
    try {
      const result = await createClient()
        ?.from('mapped_units')
        .select('*')
        .eq('unit_id', id)
        .eq('status', 'Available')
        .single();
      if (!result?.data) throw Error();
      select(result.data as Listing);
    } catch {
      toast.error('Unable to open this listing. Check availability and access.');
    } finally {
      setLoadingUnit('');
    }
  }
  const [selected, select] = useState<Listing>();
  const [failed, setFailed] = useState(false);
  const [reload, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      if (isNodeApiMode()) {
        const raw = (await nodeApi.leads.matchProperties(lead.id, page * 6)) as Array<{
          unit: {
            id: string;
            unit_number: string;
            listing_name: string | null;
            area_sqft: number;
            type: string;
            price: number;
          };
          location: {
            city: string;
            neighborhood: string | null;
            currency: string;
            purpose: string;
          };
          project_name: string;
        }>;
        if (!controller.signal.aborted) {
          setRows(
            raw.map((m) => ({
              unit_id: m.unit.id,
              unit_number: m.unit.unit_number,
              listing_name: m.unit.listing_name,
              project: m.project_name,
              city: m.location.city,
              neighborhood: m.location.neighborhood,
              area_sqft: m.unit.area_sqft,
              type: m.unit.type,
              price: m.unit.price,
              currency: m.location.currency,
              purpose: m.location.purpose,
            })) as unknown as Listing[],
          );
        }
        return;
      }
      const client = createClient();
      if (!client) throw Error();
      const { data, error } = await client
        .rpc('match_properties', { target: lead.id, skip_rows: page * 6 })
        .select(
          'unit_id,unit_number,listing_name,project,city,neighborhood,area_sqft,type,price,currency,purpose',
        )
        .abortSignal(controller.signal);
      if (error) throw error;
      if (!controller.signal.aborted) setRows(data as unknown as Listing[]);
    }
    load().catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [lead.id, page, reload]);
  function change(n: number) {
    setRows(undefined);
    setFailed(false);
    setPage(n);
    retry((v) => v + 1);
  }
  const criteria = [
    lead.desired_city,
    lead.locality,
    lead.purpose,
    lead.preferred_type,
    lead.min_beds != null && lead.min_beds + '+ beds',
    lead.min_baths != null && lead.min_baths + '+ baths',
    lead.min_area && lead.min_area + '+ sqft',
    lead.budget_min || lead.budget_max ? formatLeadBudget(lead) : lead.budget_currency || 'USD',
  ].filter(Boolean);
  return (
    <section className="min-w-0 rounded-2xl border bg-card shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
        <h3 className="flex items-center gap-2 font-semibold">
          <Search className="size-4 text-primary" />
          Property matches
        </h3>
        <Button variant="outline" size="sm" onClick={edit}>
          Edit preferences
        </Button>
      </div>
      <div className="flex flex-wrap gap-1.5 px-4 py-3">
        {criteria.map((v, i) => (
          <span
            key={i}
            className="max-w-full truncate rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary"
          >
            {v}
          </span>
        ))}
      </div>
      <p className="px-4 pb-3 text-xs text-muted-foreground">
        Available mapped units ·{' '}
        {lead.locality ? 'Preferred locality first, then lowest price' : 'Lowest price first'}
      </p>
      {failed ? (
        <div role="alert" className="p-4 text-sm">
          Matching unavailable. Check access and migration 013.{' '}
          <Button variant="outline" onClick={() => change(page)}>
            Retry
          </Button>
        </div>
      ) : !rows ? (
        <div role="status" className="m-4 h-20 animate-pulse rounded-xl bg-muted" />
      ) : !rows.length ? (
        <p className="border-t p-5 text-sm">
          No available matches. Try a wider budget or fewer requirements.
        </p>
      ) : (
        rows.slice(0, 6).map((m) => (
          <article key={m.unit_id} className="flex flex-wrap items-center gap-3 border-t p-4">
            <Building2 className="hidden size-10 rounded-xl bg-muted p-2.5 text-primary sm:block" />
            <div className="min-w-0 flex-[1_1_180px] space-y-1">
              <h4 className="truncate text-sm font-semibold">
                {m.listing_name || m.unit_number} · {m.project}
              </h4>
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <MapPin size={13} />
                {[m.neighborhood, m.city].filter(Boolean).join(', ')}
              </p>
              <p className="text-xs">
                {m.type} · {m.area_sqft} sqft · {m.purpose}
              </p>
            </div>
            <div className="space-y-2">
              <strong className="block text-sm tabular-nums">
                {m.currency} {m.price.toLocaleString()}
              </strong>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!!loadingUnit}
                  onClick={() => showDetails(m.unit_id)}
                >
                  Details
                </Button>
                {lead.stage !== 'Lost' && lead.stage !== 'Booked' && (
                  <Button size="sm" onClick={() => book(m.unit_id)}>
                    Book unit
                  </Button>
                )}
              </div>
            </div>
          </article>
        ))
      )}
      {rows && (page > 0 || rows.length > 6) && (
        <div className="flex justify-end gap-2 border-t p-3">
          <Button variant="outline" disabled={!page} onClick={() => change(page - 1)}>
            Previous
          </Button>
          <Button disabled={rows.length <= 6} onClick={() => change(page + 1)}>
            Next
          </Button>
        </div>
      )}
      {selected && <Details row={selected} close={() => select(undefined)} />}
    </section>
  );
}
