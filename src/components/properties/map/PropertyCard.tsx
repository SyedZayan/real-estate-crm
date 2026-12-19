import { Preview, MappedGallery } from '../UnitMedia';
import { useState } from 'react';
import { Bath, BedDouble, Building2, Maximize2, MapPin, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { money, type Listing } from './data';

function Photos({ row, large, detail }: { row: Listing; large: boolean; detail?: boolean }) {
  const [index, setIndex] = useState(0);
  const images = [
    ...new Set(
      [...row.images, row.featured_image].filter((x): x is string => !!x && (x.startsWith('https://') || x==='/karachi-demo.webp')),
    ),
  ];
  if (row.media_cover) {
    if (detail) return <MappedGallery key={row.unit_id} id={row.unit_id} links={images} />;
    return (
      <div className={large ? 'h-36' : 'w-24 h-28 shrink-0'}>
        <Preview key={row.media_cover} path={row.media_cover} alt={row.project} />
      </div>
    );
  }
  return (
    <div className={large ? '' : 'w-24 shrink-0'}>
      <div
        className={
          'relative grid place-items-center overflow-hidden rounded-lg bg-muted text-muted-foreground ' +
          (large ? 'h-36' : 'h-full min-h-28')
        }
      >
        <Building2 size={28} />
        {/* Remote inventory images can use different customer storage hosts. */}
        {images[index] && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={images[index]}
            loading="lazy"
            alt={row.project}
            referrerPolicy="no-referrer"
            className="absolute inset-0 size-full object-cover"
            src={images[index]}
            onError={(e) => (e.currentTarget.hidden = true)}
          />
        )}
      </div>
      {large && images.length > 1 && (
        <div className="mt-2 flex gap-2 overflow-x-auto">
          {images.map((src, i) => (
            <button
              aria-label={'Photo ' + (i + 1)}
              aria-pressed={i === index}
              key={src}
              className="shrink-0 rounded border-2 border-transparent aria-pressed:border-primary"
              onClick={() => setIndex(i)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                className="h-9 w-12 rounded object-cover"
                referrerPolicy="no-referrer"
                loading="lazy"
                src={src}
                alt=""
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
export function PropertyCard({
  row,
  select,
  close,
  details,
}: {
  row: Listing;
  select?: () => void;
  close?: () => void;
  details: () => void;
}) {
  return (
    <article
      className={
        'relative rounded-xl bg-card p-3 text-xs text-card-foreground ' +
        (select ? 'flex gap-3' : 'space-y-3')
      }
    >
      <Photos row={row} large={!select} />
      {close && (
        <button
          aria-label="Close preview"
          onClick={close}
          className="absolute right-4 top-4 rounded-full bg-card p-2 shadow"
        >
          <X size={16} />
        </button>
      )}
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <strong className="text-base tracking-tight">{money(row)}</strong>
          <span
            className={
              'rounded-full px-2 py-1 text-[10px] font-semibold ' +
              (row.status === 'Available'
                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'bg-muted')
            }
          >
            {row.status}
          </span>
        </div>
        <h3 className="font-semibold">
          {select ? (
            <button className="text-left after:absolute after:inset-0" onClick={select}>
              {row.listing_name || row.project} · {row.unit_number}
            </button>
          ) : (
            (row.listing_name || row.project) + ' · ' + row.unit_number
          )}
        </h3>
        <p>
          {row.type} · For {row.purpose.toLowerCase()}
        </p>
        <p className={'text-muted-foreground ' + (select ? 'line-clamp-2' : '')}>
          <MapPin className="mr-1 inline" size={13} />
          {row.address}
        </p>
        <p className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
          <BedDouble aria-label="Bedrooms" size={15} />
          {row.bedrooms ?? '—'} <Bath aria-label="Bathrooms" size={14} />
          {row.bathrooms ?? '—'} <Maximize2 size={13} />
          {row.area_sqft.toLocaleString()} ft²
        </p>
        {select ? (
          <button className="relative font-semibold text-primary hover:underline" onClick={details}>
            View details →
          </button>
        ) : (
          <Button className="mt-2 w-full" onClick={details}>
            View full details
          </Button>
        )}
      </div>
    </article>
  );
}
export function Details({ row, close, edit }: { row: Listing; close: () => void; edit?: () => void }) {
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogTitle>
          {row.listing_name || row.project} · {row.unit_number}
        </DialogTitle>
        <DialogDescription>
          {row.building} · Floor {row.floor} · {row.type}
        </DialogDescription>
        {edit && (
          <Button variant="outline" onClick={edit}>
            Edit listing
          </Button>
        )}
        <Photos row={row} large detail />
        <strong className="text-xl">
          {money(row)} · {row.purpose}
        </strong>
        <p>
          {row.address}
          <br />
          {[row.neighborhood, row.city, row.country].filter(Boolean).join(', ')}
        </p>
        <p>
          {row.status} · {row.bedrooms ?? '—'} beds · {row.bathrooms ?? '—'} baths ·{' '}
          {row.area_sqft.toLocaleString()} ft²
        </p>
        {row.description && (
          <p className="whitespace-pre-line text-muted-foreground">{row.description}</p>
        )}
        <a
          className="font-semibold text-primary"
          href={'https://www.google.com/maps/search/?api=1&query=' + row.lat + ',' + row.lng}
          target="_blank"
          rel="noreferrer"
        >
          Open directions ↗
        </a>
      </DialogContent>
    </Dialog>
  );
}
