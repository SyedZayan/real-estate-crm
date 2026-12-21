import {useBrand} from '@/lib/branding';
import { useEffect, useState } from 'react';
import mapboxgl from 'mapbox-gl';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { db, coordinates, type LocationData, type Point } from './data';
import { AddressSearch } from './AddressSearch';
import { useMap } from './useMap';
import type { PropertyUnit } from '@/lib/types/crm';

export default function LocationEditor({ unit, close }: { unit: PropertyUnit; close: () => void }) {
  const identity=useBrand();const [initial, setInitial] = useState<LocationData | null>();
  const [error, setError] = useState('');
  useEffect(() => {
    const c = new AbortController();
    async function load() {
      try {
        const { data: permission, error } = await db()
          .from('map_permissions')
          .select('editable')
          .eq('unit_id', unit.id)
          .abortSignal(c.signal)
          .maybeSingle();
        if (error || !permission?.editable)
          throw Error('Editing requires director access to this project and a synced unit.');
        const result = await db()
          .from('unit_locations')
          .select('*')
          .eq('unit_id', unit.id)
          .abortSignal(c.signal)
          .maybeSingle();
        if (result.error) throw Error('Could not load the saved location.');
        if (!c.signal.aborted) setInitial(result.data);
      } catch (e) {
        if (!c.signal.aborted) setError((e as Error).message);
      }
    }
    load();
    return () => c.abort();
  }, [unit.id]);
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Map listing · {unit.unit_number}</DialogTitle>
          <DialogDescription>
            Confirm the exact location before publishing to your team.
          </DialogDescription>
        </DialogHeader>
        {error ||
          (initial === undefined ? (
            'Loading location…'
          ) : (
            <Editor currency={identity.currency} unit={unit} initial={initial} close={close} />
          ))}
      </DialogContent>
    </Dialog>
  );
}
function Editor({currency,
  unit,
  initial,
  close,
}: {
  unit: PropertyUnit;
  currency?:string; initial: LocationData | null;
  close: () => void;
}) {
  const { container, map, problem, reload } = useMap();
  const [fields, set] = useState({
    country: initial?.country ?? '',
    city: initial?.city ?? '',
    address: initial?.address ?? '',
    neighborhood: initial?.neighborhood ?? '',
    lng: String(initial?.lng ?? ''),
    lat: String(initial?.lat ?? ''),
  });
  const [busy, setBusy] = useState(false);
  const { lng, lat } = fields;
  function position([x, y]: Point) {
    set((f) => ({ ...f, lng: x.toFixed(7), lat: y.toFixed(7) }));
  }
  useEffect(() => {
    if (!map) return;
    const click = (e: mapboxgl.MapMouseEvent) => position(e.lngLat.wrap().toArray());
    map.on('click', click);
    return () => {
      map.off('click', click);
    };
  }, [map]);
  useEffect(() => {
    const point: Point = [Number(lng), Number(lat)];
    if (!map || !lng || !lat || !coordinates(point)) return;
    const marker = new mapboxgl.Marker({ draggable: true, color: '#005163' })
      .setLngLat(point)
      .addTo(map);
    marker.on('dragend', () => position(marker.getLngLat().wrap().toArray()));
    map.easeTo({ center: point, zoom: Math.max(16, map.getZoom()) });
    return () => {
      marker.remove();
    };
  }, [map, lng, lat]);
  async function save(form: FormData | null) {
    const data = (key: string) => String(form?.get(key) ?? '').trim();
    const count = (key: string) => (data(key) ? Number(data(key)) : null);
    const images = data('images')
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (images.length > 12 || images.some((s) => !URL.canParse(s) || new URL(s).protocol !== 'https:'))
      return toast.error('Use up to 12 HTTPS image links.');
    if (
      form &&
      (!coordinates([+lng, +lat]) ||
        !fields.address.trim() ||
        !fields.city.trim() ||
        !fields.country.trim())
    )
      return toast.error('Check your address and coordinates.');
    setBusy(true);
    try {
      const table = db().from('unit_locations');
      const query = form
        ? table.upsert({
            ...fields,
            lng: +lng,
            lat: +lat,
            images,
            unit_id: unit.id,
            currency: data('currency').toUpperCase(),
            purpose: data('purpose'),
            bedrooms: count('bedrooms'),
            bathrooms: count('bathrooms'),
          })
        : table.delete().eq('unit_id', unit.id);
      const { error } = await query.select('unit_id').single();
      if (error) throw error;
      toast.success(form ? 'Map listing saved.' : 'Removed from map.');
      close();
    } catch {
      toast.error('Could not update listing. Check your access and field values.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="space-y-3 text-xs"
      onSubmit={(e) => {
        e.preventDefault();
        void save(new FormData(e.currentTarget));
      }}
    >
      <AddressSearch
        permanent
        onPick={({ properties: p, geometry: g }) => {
          const c = p.context;
          set({
            address: p.full_address || p.name,
            city: c?.place?.name || c?.locality?.name || '',
            country: c?.country?.name || '',
            neighborhood: c?.neighborhood?.name || '',
            lng: String(g.coordinates[0]),
            lat: String(g.coordinates[1]),
          });
        }}
      />
      <div className="relative h-52 overflow-hidden rounded-lg bg-muted">
        <div ref={container} className="absolute inset-0 size-full" />
        {problem && (
          <p className="absolute inset-0 grid place-content-center bg-muted p-5">
            {problem}
            <button type="button" onClick={reload}>
              Retry
            </button>
          </p>
        )}
      </div>
      <p className="text-muted-foreground">
        Click the map or drag the marker. Coordinates can also be entered manually.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 [&_input]:mt-1 [&_input]:w-full [&_input]:rounded-md [&_input]:border [&_input]:p-2">
        {(['address', 'country', 'city', 'neighborhood', 'lng', 'lat'] as const).map((k) => {
          const geo = k === 'lng' || k === 'lat';
          const max = k === 'lng' ? 180 : 90;
          return (
            <label key={k} className="capitalize">
              {k === 'lng' ? 'Longitude' : k === 'lat' ? 'Latitude' : k}
              <input
                required={k !== 'neighborhood'}
                maxLength={k === 'address' ? 500 : 120}
                {...(geo ? { type: 'number', step: 'any', min: -max, max } : {})}
                value={fields[k]}
                onChange={(e) => set({ ...fields, [k]: e.target.value })}
              />
            </label>
          );
        })}
        <label>
          Listing
          <select
            className="mt-1 block w-full rounded-md border bg-card p-2"
            name="purpose"
            defaultValue={initial?.purpose}
          >
            <option>Sale</option>
            <option>Rent</option>
          </select>
        </label>
        <label>
          Currency · {unit.price.toLocaleString()}
          <input
            required
            pattern="[a-zA-Z]{3}"
            name="currency"
            defaultValue={initial?.currency ?? currency ?? 'USD'}
          />
        </label>
        {(['bedrooms', 'bathrooms'] as const).map((k) => (
          <label key={k} className="capitalize">
            {k}
            <input
              type="number"
              name={k}
              min={0}
              max={100}
              defaultValue={
                initial?.[k] ??
                (k === 'bedrooms'
                  ? unit.type === 'Studio'
                    ? 0
                    : unit.type.match(/^\d+/)?.[0]
                  : undefined)
              }
            />
          </label>
        ))}
      </div>
      <label className="block">
        Gallery · one HTTPS image URL per line
        <textarea
          className="mt-1 w-full rounded-md border p-2"
          name="images"
          defaultValue={initial?.images.join('\n')}
        />
      </label>
      <div className="flex justify-end gap-2">
        {initial && (
          <Button
            type="button"
            disabled={busy}
            variant="outline"
            onClick={() => {
              if (confirm('Remove this listing from the map? Inventory will be preserved.'))
                void save(null);
            }}
          >
            Remove from map
          </Button>
        )}
        <Button type="submit" disabled={busy}>
          Save location
        </Button>
      </div>
    </form>
  );
}
