import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { coordinates, token, type Point } from './data';
export type Place = {
  geometry: { coordinates: Point };
  properties: {
    mapbox_id: string;
    full_address: string;
    name: string;
    bbox?: [number, number, number, number];
    context?: Record<string, { name: string }>;
  };
};
export function AddressSearch({
  onPick,
  permanent = false,
}: {
  onPick: (place: Place) => void;
  permanent?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Place[]>([]);
  const [message, setMessage] = useState('');
  const selection = useRef<AbortController | null>(null);
  useEffect(() => () => selection.current?.abort(), []);
  async function pick(place: Place) {
    selection.current?.abort();
    const c = new AbortController();
    selection.current = c;
    let result = place;
    if (permanent) {
      setMessage('Verifying address…');
      try {
        const params = new URLSearchParams({
          q: place.properties.mapbox_id,
          permanent: 'true',
          access_token: token!,
          limit: '1',
          autocomplete: 'false',
        });
        const response = await fetch('https://api.mapbox.com/search/geocode/v6/forward?' + params, {
          signal: c.signal,
          cache: 'no-store',
        });
        if (!response.ok) throw Error();
        result = (await response.json()).features[0];
        if (
          !coordinates(result.geometry.coordinates) ||
          result.properties.mapbox_id !== place.properties.mapbox_id
        )
          throw Error();
      } catch {
        if (!c.signal.aborted)
          setMessage('Could not verify this address. Check permanent geocoding access.');
        return;
      }
    }
    if (c.signal.aborted) return;
    setOpen(false);
    setQuery(result.properties.full_address || result.properties.name);
    onPick(result);
  }
  useEffect(() => {
    if (!open || query.trim().length < 3 || !token?.startsWith('pk.')) return;
    const c = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          q: query.trim(),
          access_token: token!,
          limit: '5',
        });
        const response = await fetch('https://api.mapbox.com/search/geocode/v6/forward?' + params, {
          signal: c.signal,
          cache: 'no-store',
        });
        if (!response.ok) throw Error();
        const data: Place[] = (await response.json()).features.filter((p: Place) =>
          coordinates(p.geometry.coordinates),
        );
        if (!c.signal.aborted) {
          setItems(data);
          setMessage(data.length ? '' : 'No matching places.');
        }
      } catch {
        if (!c.signal.aborted) setMessage('Address search unavailable. Check Mapbox access.');
      }
    }, 400);
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [open, query]);
  return (
    <div
      className="relative min-w-0 flex-1"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false);
      }}
    >
      <Search size={16} className="absolute left-3 top-3 text-muted-foreground" />
      <input
        aria-label="Search city, neighborhood or address"
        className="h-10 w-full rounded-lg border bg-background px-9 text-xs"
        placeholder="City, neighborhood or address"
        maxLength={240}
        disabled={!token?.startsWith('pk.')}
        value={query}
        onChange={(e) => {
          selection.current?.abort();
          setQuery(e.target.value);
          setItems([]);
          setMessage('Searching…');
          setOpen(true);
        }}
      />
      {query && (
        <button
          type="button"
          aria-label="Clear search text"
          className="absolute right-2 top-3"
          onClick={() => {
            selection.current?.abort();
            setQuery('');
            setOpen(false);
          }}
        >
          <X size={16} />
        </button>
      )}
      {open && query.trim().length >= 3 && (
        <div className="absolute inset-x-0 top-11 z-40 rounded-lg border bg-popover p-2 text-xs shadow-lg">
          {message ||
            items.map((place, i) => (
              <button
                type="button"
                className="block w-full rounded-md p-2 text-left hover:bg-muted focus:bg-muted"
                key={i}
                onClick={() => void pick(place)}
              >
                {place.properties.full_address || place.properties.name}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
