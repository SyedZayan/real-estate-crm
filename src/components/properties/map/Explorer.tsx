import mapboxgl, { type GeoJSONSource } from 'mapbox-gl';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { List, Map as MapIcon, MapPinOff, Layers, PenTool } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useMap, satellite, streets } from './useMap';
import { draw, setup, plot, label } from './layers';
import { search, viewport, grouped, type Listing, type Filters, type Point, type Bounds } from './data';
import { FilterBar } from './Filters';
import { Details, PropertyCard } from './PropertyCard';

const pageSize = 40;
const control =
  'rounded-full border bg-card px-3 py-2 text-xs font-semibold shadow-sm hover:bg-muted disabled:opacity-60';
export default function Explorer({edit: editListing,editable,revision: inventoryRevision}: {
  edit: (id: string) => void; editable: Set<string>; revision: number;
}) {
  const { map, container, problem, reload } = useMap();
  const [rows, setRows] = useState<Listing[]>([]);
  const [filters, filter] = useState<Filters>({});
  const [bounds, area] = useState<Bounds | null>(null);
  const [polygon, region] = useState<Point[]>([]);
  const [draft, edit] = useState<Point[] | null>(null);
  const [busy, loading] = useState(true);
  const [error, fail] = useState('');
  const [revision, refresh] = useState(0);
  const [style, styleReady] = useState(0);
  const [aerial, layer] = useState(false);
  const [reset, key] = useState(0);
  const [page, paginate] = useState(0);
  const [selected, choose] = useState('');
  const [hover, highlight] = useState('');
  const [details, show] = useState<Listing>();
  const [list, toggle] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => grouped(rows), [rows]);
  const active = rows.find((r) => r.unit_id === selected);
  const focused = (hover && rows.find((r) => r.unit_id === hover)) || active;
  const siblings = active ? groups.get([active.lng, active.lat].join(',')) : null;

  useEffect(() => {
    const c = new AbortController();
    const timer = setTimeout(async () => {
      loading(true);
      fail('');
      highlight('');
      show(undefined);
      try {
        const data = await search(filters, bounds, polygon, c.signal);
        if (!c.signal.aborted) {
          setRows(data);
          choose((id) => (data.some((r) => r.unit_id === id) ? id : ''));
          paginate(0);
          panel.current?.scrollTo(0, 0);
        }
      } catch (e) {
        if (!c.signal.aborted) {
          fail((e as Error).message);
          setRows([]);
        }
      } finally {
        if (!c.signal.aborted) loading(false);
      }
    }, 260);
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [bounds, filters, polygon, revision, inventoryRevision]);

  useEffect(() => {
    if (!map) return;
    const init = () => {
      setup(map);
      styleReady((v) => v + 1);
    };
    init();
    map.on('style.load', init);
    return () => {
      map.off('style.load', init);
    };
  }, [map]);
  useEffect(() => {
    if (map) plot(map, groups);
  }, [map, groups, style]);
  useEffect(() => {
    if (map) draw(map, draft ?? polygon);
  }, [map, draft, polygon, style]);
  useEffect(() => {
    if (!map || bounds || !rows.length) return;
    const box = new mapboxgl.LngLatBounds();
    rows.forEach((r) => box.extend([r.lng, r.lat]));
    map.fitBounds(box, { padding: 55, maxZoom: 16, duration: 550 });
  }, [map, rows, bounds]);
  useEffect(() => {
    if (!map || !focused) return;
    const el = document.createElement('span');
    el.className =
      'pointer-events-none rounded-full border-2 border-white bg-[#3b4876] px-3 py-1.5 text-xs font-bold text-white shadow-lg';
    el.textContent = label([focused]);
    const marker = new mapboxgl.Marker({ element: el }).setLngLat([focused.lng, focused.lat]).addTo(map);
    return () => {
      marker.remove();
    };
  }, [map, focused]);
  function searchArea() {
    const b = map?.getBounds();
    if (b) area(viewport(b.getWest(), b.getSouth(), b.getEast(), b.getNorth()));
  }
  function reveal(id: string) {
    const index = rows.findIndex((r) => r.unit_id === id);
    if (index < 0) return;
    paginate(Math.floor(index / pageSize));
    requestAnimationFrame(() => {
      const el = document.getElementById('unit-' + id);
      if (panel.current && el) panel.current.scrollTo({ top: el.offsetTop, behavior: 'smooth' });
    });
  }
  const moved = useEffectEvent(
    (e: mapboxgl.MapboxEvent & { originalEvent?: unknown; searchPlace?: boolean }) => {
      if ((e.originalEvent || e.searchPlace) && !draft) searchArea();
    },
  );
  const clicked = useEffectEvent(async (e: mapboxgl.MapMouseEvent) => {
    if (!map) return;
    if (draft) {
      if (draft.length < 128) edit([...draft, e.lngLat.wrap().toArray()]);
      return;
    }
    if (!map.getLayer('prices')) return;
    const hit = map.queryRenderedFeatures(e.point, { layers: ['prices', 'clusters'] })[0];
    if (!hit || hit.geometry.type !== 'Point') {
      choose('');
      return;
    }
    const center = hit.geometry.coordinates as Point;
    if (hit.properties?.cluster) {
      try {
        map
          .getSource<GeoJSONSource>('inventory')!
          .getClusterExpansionZoom(hit.properties.cluster_id, (err, zoom) => {
            if (!err && zoom != null) map.easeTo({ center, zoom }, { searchPlace: true });
          });
      } catch {
        searchArea();
      }
    } else {
      const row = groups.get(hit.properties?.key)?.[0];
      if (row) {
        choose(row.unit_id);
        reveal(row.unit_id);
      }
    }
  });
  const pointer = useEffectEvent((e: mapboxgl.MapMouseEvent) => {
    if (!map?.getLayer('prices')) return;
    const hit = map.queryRenderedFeatures(e.point, { layers: ['prices', 'clusters'] })[0];
    map.getCanvas().style.cursor = draft ? 'crosshair' : hit ? 'pointer' : '';
    const id = groups.get(hit?.properties?.key)?.[0]?.unit_id || '';
    if (id && id !== hover && !draft) reveal(id);
    highlight(draft ? '' : id);
  });
  useEffect(() => {
    if (!map) return;
    const leave = () => highlight('');
    map.on('moveend', moved);
    map.on('click', clicked);
    map.on('mousemove', pointer);
    map.on('mouseout', leave);
    return () => {
      map.off('moveend', moved);
      map.off('click', clicked);
      map.off('mousemove', pointer);
      map.off('mouseout', leave);
    };
  }, [map]);
  return (
    <section className="space-y-3">
      <FilterBar
        key={reset}
        apply={filter}
        reset={() => {
          key(reset + 1);
          filter({});
          area(null);
          edit(null);
          region([]);
          choose('');
          map?.easeTo({ zoom: 1 });
        }}
        pick={(place) => {
          if (!map) return;
          toggle(false);
          edit(null);
          region([]);
          choose('');
          const box = place.properties.bbox;
          if (box) map.fitBounds(box, { padding: 30, maxZoom: 16 }, { searchPlace: true });
          else map.flyTo({ center: place.geometry.coordinates, zoom: 16 }, { searchPlace: true });
        }}
      />
      <div className="flex items-center justify-between text-sm xl:hidden">
        <strong>{busy ? 'Searching…' : rows.length + ' properties'}</strong>
        <Button variant="outline" size="sm" onClick={() => toggle(!list)}>
          {list ? (
            <>
              <MapIcon />
              Map
            </>
          ) : (
            <>
              <List />
              List
            </>
          )}
        </Button>
      </div>
      <div className="flex h-[calc(100dvh-16rem)] min-h-[480px] overflow-hidden rounded-2xl border bg-card shadow-sm">
        <aside
          className={
            (list ? 'flex ' : 'hidden ') + 'w-full flex-col border-r md:w-[42%] xl:flex xl:w-[35%]'
          }
        >
          <div
            className="flex items-center justify-between border-b px-4 py-3 text-sm font-semibold"
            aria-live="polite"
          >
            {busy ? 'Finding properties…' : rows.length.toLocaleString() + ' properties'}
            <span className="text-xs font-normal text-muted-foreground">
              {polygon.length ? 'In boundary' : bounds ? 'In view' : 'All locations'}
            </span>
          </div>
          <div ref={panel} className="relative min-h-0 flex-1 space-y-2 overflow-y-auto bg-muted/30 p-2">
            {busy ? (
              [1, 2, 3].map((k) => <div key={k} className="h-40 animate-pulse rounded-xl bg-muted" />)
            ) : !rows.length ? (
              <div className="space-y-3 p-6 text-center text-sm">
                <MapPinOff className="mx-auto text-muted-foreground" />
                <p>
                  {error ||
                    'No mapped units match. Reset filters or add a verified location from inventory.'}
                </p>
                {error && (
                  <Button variant="outline" onClick={() => refresh(revision + 1)}>
                    Retry
                  </Button>
                )}
              </div>
            ) : (
              rows.slice(page * pageSize, (page + 1) * pageSize).map((row) => (
                <div
                  id={'unit-' + row.unit_id}
                  key={row.unit_id}
                  onMouseEnter={() => highlight(row.unit_id)}
                  onMouseLeave={() => highlight('')}
                  className={
                    'rounded-xl border transition-colors ' +
                    (selected === row.unit_id
                      ? 'border-primary ring-1 ring-primary'
                      : hover === row.unit_id
                        ? 'border-primary shadow-md'
                        : 'border-border')
                  }
                >
                  <PropertyCard
                    row={row}
                    details={() => show(row)}
                    select={() => {
                      choose(row.unit_id);
                      toggle(false);
                      map?.easeTo(
                        {
                          center: [row.lng, row.lat],
                          zoom: Math.max(16, map.getZoom()),
                          offset: [0, -80],
                        },
                        { searchPlace: true },
                      );
                    }}
                  />
                </div>
              ))
            )}
          </div>
          {rows.length > pageSize && (
            <div className="flex items-center justify-between gap-1 p-2 text-xs">
              {[-1, 1].map((n) => (
                <Button
                  key={n}
                  size="sm"
                  variant="outline"
                  disabled={n < 0 ? !page : (page + 1) * pageSize >= rows.length}
                  onClick={() => {
                    paginate(page + n);
                    panel.current?.scrollTo(0, 0);
                  }}
                >
                  {n < 0 ? 'Previous' : 'Next'}
                </Button>
              ))}
              {page + 1} / {Math.ceil(rows.length / pageSize)}
            </div>
          )}
        </aside>
        <div className={'relative min-w-0 flex-1 bg-muted ' + (list ? 'hidden md:block' : '')}>
          <div className="absolute inset-0 size-full" ref={container} />
          {problem || !map ? (
            <div className="absolute inset-0 grid place-content-center gap-3 bg-muted p-8 text-center text-sm">
              {problem || 'Loading map…'}
              {problem && (
                <Button variant="outline" onClick={reload}>
                  Retry map
                </Button>
              )}
            </div>
          ) : (
            <>
              <div className="absolute left-3 right-14 top-3 flex flex-wrap gap-1.5">
                <button
                  className={control}
                  onClick={() => {
                    map.setStyle(aerial ? streets : satellite, {
                      diff: false, localFontFamily: undefined, localIdeographFontFamily: 'sans-serif',
                    });
                    layer(!aerial);
                  }}
                >
                  <Layers size={14} className="mr-1 inline" />
                  {aerial ? 'Streets' : 'Satellite'}
                </button>
                {!draft && (
                  <button className={control} onClick={searchArea}>
                    Search this area
                  </button>
                )}
                {draft ? (
                  <>
                    <button
                      className={control}
                      disabled={draft.length < 3}
                      onClick={() => {
                        region(draft);
                        area(null);
                        edit(null);
                      }}
                    >
                      Apply ({draft.length})
                    </button>
                    <button className={control} onClick={() => edit(draft.slice(0, -1))}>
                      Undo
                    </button>
                    <button className={control} onClick={() => edit(null)}>
                      Cancel
                    </button>
                  </>
                ) : polygon.length ? (
                  <button
                    className={control}
                    onClick={() => {
                      region([]);
                      area(null);
                    }}
                  >
                    Clear boundary
                  </button>
                ) : (
                  <button
                    className={control}
                    onClick={() => {
                      choose('');
                      edit([]);
                    }}
                  >
                    <PenTool size={13} className="mr-1 inline" />
                    Draw area
                  </button>
                )}
              </div>
              {draft && (
                <p className="absolute bottom-9 left-3 rounded-lg bg-card p-2 text-xs">
                  Tap at least three corners, then apply.
                </p>
              )}
              {active && !draft && (
                <div className="absolute inset-x-2 bottom-8 max-h-[72%] overflow-auto rounded-xl border bg-card shadow-xl sm:left-4 sm:right-auto sm:w-80">
                  {siblings && siblings.length > 1 && (
                    <select
                      aria-label="Units at this location"
                      className="w-full bg-card p-3 text-sm"
                      value={active.unit_id}
                      onChange={(e) => {
                        choose(e.target.value);
                        reveal(e.target.value);
                      }}
                    >
                      {siblings.map((r) => (
                        <option value={r.unit_id} key={r.unit_id}>
                          {r.building} · {r.unit_number}
                        </option>
                      ))}
                    </select>
                  )}
                  <PropertyCard
                    key={active.unit_id}
                    row={active}
                    close={() => choose('')}
                    details={() => {
                      if (document.fullscreenElement) void document.exitFullscreen();
                      show(active);
                    }}
                  />
                </div>
              )}
            </>
          )}
          {!list && !active && !draft && !problem && (error || (!rows.length && !busy)) && (
            <button
              onClick={() => toggle(true)}
              className="absolute inset-x-3 bottom-10 rounded-lg bg-card p-3 text-xs shadow md:hidden"
            >
              {error || 'No mapped units in this area.'}
            </button>
          )}
        </div>
      </div>
      {details && <Details row={details} close={() => show(undefined)}
        edit={editable.has(details.project_id) ? () => { show(undefined); editListing(details.unit_id); } : undefined} />}
    </section>
  );
}
