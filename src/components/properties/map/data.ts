import { createClient } from '@/lib/supabase/client';
import { isNodeApiMode } from '@/lib/api/client';
import { nodeApi } from '@/lib/api';
import type { PropertyUnit } from '@/lib/types/crm';

export type Point = [number, number];
export type Bounds = { west: number; south: number; east: number; north: number };
export type LocationData = {
  unit_id: string;
  lng: number;
  lat: number;
  country: string;
  city: string;
  address: string;
  neighborhood: string;
  images: string[];
  currency: string;
  purpose: string;
  bedrooms: number | null;
  bathrooms: number | null;
};
export type Listing = LocationData &
  Pick<PropertyUnit, 'unit_number' | 'type' | 'floor' | 'area_sqft' | 'status' | 'price'> & {
    building: string;
    project: string;
    project_id: string;
    media_cover?: string | null;
    listing_name: string | null;
    description: string | null;
    featured_image: string | null;
  };
export type Filters = Record<string, string>;
export const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
export function db() {
  const client = createClient();
  if (!client) throw Error('Connect Supabase to use mapped inventory.');
  return client;
}
export function money(row: Listing, compact = false) {
  const value = row.price;
  if (compact && row.currency === 'PKR' && value >= 10000000)
    return 'PKR ' + Number((value / 10000000).toFixed(2)) + ' Cr';
  return (
    row.currency +
    ' ' +
    new Intl.NumberFormat(
      'en-US',
      compact ? { notation: 'compact', maximumFractionDigits: 1 } : { maximumFractionDigits: 2 },
    ).format(value)
  );
}
export function coordinates(row: Point) {
  return (
    Number.isFinite(row[0]) &&
    Number.isFinite(row[1]) &&
    Math.abs(row[0]) <= 180 &&
    Math.abs(row[1]) <= 90
  );
}
export function viewport(w: number, s: number, e: number, n: number): Bounds {
  const wrap = (v: number) => ((((v + 180) % 360) + 360) % 360) - 180;
  return {
    west: e - w >= 360 ? -180 : wrap(w),
    east: e - w >= 360 ? 180 : wrap(e),
    north: Math.min(90, n),
    south: Math.max(-90, s),
  };
}
export function grouped(rows: Listing[]) {
  const groups = new Map<string, Listing[]>();
  for (const row of rows) {
    const key = [row.lng, row.lat].join(',');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }
  return groups;
}
export async function search(
  filters: Filters,
  bounds: Bounds | null,
  polygon: Point[],
  signal: AbortSignal,
) {
  if (isNodeApiMode()) {
    const raw = (await nodeApi.projects.searchMapUnits({
      ...(filters as Record<string, string | number | undefined>),
      ...(bounds ?? {}),
    })) as Array<{
      unit: {
        id: string;
        unit_number: string;
        listing_name: string | null;
        type: string;
        floor: number;
        area_sqft: number;
        price: number;
        status: string;
        assigned_to: string | null;
      };
      location: {
        city: string;
        neighborhood: string | null;
        address: string | null;
        lat: number;
        lng: number;
        currency: string;
        purpose: string;
        bedrooms: number | null;
        bathrooms: number | null;
        images: string[];
      };
      project_id: string;
      project_name: string;
      building_name: string;
    }>;

    return raw.map((item) => ({
      unit_id: item.unit.id,
      unit_number: item.unit.unit_number,
      listing_name: item.unit.listing_name,
      project_id: item.project_id,
      project: item.project_name,
      building: item.building_name,
      city: item.location.city,
      neighborhood: item.location.neighborhood,
      address: item.location.address,
      lat: item.location.lat,
      lng: item.location.lng,
      currency: item.location.currency,
      purpose: item.location.purpose,
      bedrooms: item.location.bedrooms,
      bathrooms: item.location.bathrooms,
      images: item.location.images,
      area_sqft: item.unit.area_sqft,
      type: item.unit.type,
      price: item.unit.price,
      status: item.unit.status,
      floor: item.unit.floor,
      assigned_to: item.unit.assigned_to,
    })) as unknown as Listing[];
  }
  const client = db();
  const { data: session } = await client.auth.getSession();
  if (!session.session) throw Error('Sign in with your Supabase account to view mapped properties.');
  const results: Listing[] = [];
  const args = {
    filters,
    ...bounds,
    boundary: polygon.length ? '(' + polygon.map((p) => '(' + p.join(',') + ')').join(',') + ')' : null,
  };
  for (;;) {
    signal.throwIfAborted();
    const { data, error } = await client
      .rpc('search_mapped_units', args)
      .order('unit_id')
      .range(results.length, results.length + 499)
      .abortSignal(signal);
    if (error) throw Error('Unable to load mapped units. Check the map migration and connection.');
    if (!results.length && !data.length) {
      const { data: access, error: accessError } = await client
        .from('map_project_access')
        .select('project_id')
        .limit(1)
        .abortSignal(signal);
      if (accessError) throw Error('Could not read project access. Check your connection.');
      if (!access?.length) throw Error('Ask your administrator for map access to a project.');
    }
    results.push(...data);
    if (data.length < 500) return results;
  }
}
