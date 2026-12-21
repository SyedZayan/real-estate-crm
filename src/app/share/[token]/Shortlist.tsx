'use client';
/* eslint-disable @next/next/no-img-element -- Client-approved gallery hosts */
import {useBrand} from '@/lib/branding';
import { useState } from 'react';
import { Download, MapPin, MessageCircle, Building2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
export type Home = {
  name: string;
  project: string;
  city: string;
  district: string;
  price: number;
  currency: string;
  area: number;
  type: string;
  purpose: string;
  beds: number | null;
  baths: number | null;
  lat: number | null;
  lng: number | null;
  photo: string | null;
  images: string[] | null;
};
export type Selection = {
  title: string;
  agent: string;
  contact: string | null;
  expires: string;
  items: Home[];
};
export const safe = (url: string | null): url is string =>
  !!url && (url === '/karachi-demo.webp' || url.startsWith('https://'));
export const facts = (u: Home) =>
  [
    u.type,
    u.area.toLocaleString('en-US') + ' sqft',
    u.beds != null ? u.beds + ' beds' : '',
    u.baths != null ? u.baths + ' baths' : '',
  ]
    .filter(Boolean)
    .join(' · ');
export const price = (u: Home) =>
  u.currency + ' ' + u.price.toLocaleString('en-US') + (u.purpose ? ' · ' + u.purpose : '');
function Gallery({ home }: { home: Home }) {
  const [index, setIndex] = useState(0);
  const images = [...new Set([home.photo, ...(home.images ?? [])].filter(safe))];
  return (
    <div className="relative grid aspect-[4/3] place-items-center overflow-hidden rounded-xl bg-muted">
      <Building2 className="text-muted-foreground" />
      {images[index] && (
        <img
          alt={home.name}
          className="absolute inset-0 size-full object-cover"
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          src={images[index]}
        />
      )}
      {images.length > 1 && (
        <button
          className="absolute bottom-3 right-3 rounded-full bg-black/70 px-3 py-2 text-xs text-white"
          onClick={() => setIndex((index + 1) % images.length)}
        >
          Next photo · {index + 1}/{images.length}
        </button>
      )}
    </div>
  );
}
export default function Shortlist({ data }: { data: Selection }) {
  const identity=useBrand();const [busy, setBusy] = useState(false);
  async function download() {
    setBusy(true);
    try {
      await (await import('./brochure')).download(data);
    } catch {
      toast.error('Unable to prepare the PDF. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="min-h-screen bg-background pb-12">
      <header className="bg-[#091a2b] text-white">
        <div className="mx-auto max-w-5xl px-5 py-8 sm:py-12">
          <div className="flex items-center gap-2 font-bold">
            {identity.logo?<img className="size-10 rounded-lg bg-white object-contain" alt="" src={identity.logo}/>:<Building2 className="text-teal-300" />}{identity.company}
          </div>
          <p className="mt-2 break-words text-sm">{identity.contact} {identity.address}</p><h1 className="mt-8 break-words text-3xl font-bold sm:text-4xl">{data.title}</h1>
          <p className="my-4 text-sm text-slate-300">
            Prepared by {data.agent} · {data.items.length} available · Valid until{' '}
            {data.expires.slice(0, 10)} UTC
          </p>
          <Button
            disabled={busy}
            onClick={download}
            className="rounded-full bg-teal-300 text-slate-950 hover:bg-teal-200"
          >
            <Download />
            {busy ? 'Preparing brochure…' : 'Download PDF'}
          </Button>
        </div>
      </header>
      <div className="mx-auto grid max-w-5xl gap-5 p-5 sm:grid-cols-2">
        {data.items.map((u, i) => (
          <article key={i} className="min-w-0 space-y-3 rounded-2xl border bg-card p-4 shadow-sm">
            <Gallery home={u} />
            <p className="text-xs text-muted-foreground">
              {u.project} · {u.city}
            </p>
            <h2 className="break-words text-lg font-semibold">{u.name}</h2>
            <p className="text-xl font-bold text-primary">{price(u)}</p>
            <p className="text-sm">{facts(u)}</p>
            {u.photo === '/karachi-demo.webp' && (
              <p className="text-xs text-muted-foreground">Fictional listing · Illustrative photo</p>
            )}
            <div className="flex flex-wrap gap-4 border-t pt-3 text-sm font-medium">
              {u.lat != null && u.lng != null && (
                <a
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1"
                  href={'https://www.google.com/maps/search/?api=1&query=' + u.lat + ',' + u.lng}
                >
                  <MapPin size={16} />
                  Approximate area
                </a>
              )}
              {data.contact && (
                <a
                  className="flex items-center gap-1 text-primary"
                  href={
                    'https://wa.me/' +
                    data.contact +
                    '?text=' +
                    encodeURIComponent('I am interested in ' + u.name + ' at ' + u.project)
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  <MessageCircle size={16} />
                  WhatsApp
                </a>
              )}
            </div>
          </article>
        ))}
      </div>
    </main>
  );
}
