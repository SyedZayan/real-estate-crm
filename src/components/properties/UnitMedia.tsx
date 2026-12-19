'use client';
/* eslint-disable @next/next/no-img-element -- Private signed URLs and local object URLs */
import { useEffect, useRef, useState } from 'react';
import { Camera, Play, Star, X, Film } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { getApiBaseUrl, isNodeApiMode } from '@/lib/api/client';
import { nodeApi } from '@/lib/api';
import { videoItem, validateFiles, type MediaItem } from '@/lib/unit-upload';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';

type Request = { path: string; resolve: (url: string) => void };
let queue: Request[] = [];
function signed(path: string) {
  return new Promise<string>((resolve) => {
    queue.push({ path, resolve });
    if (queue.length !== 1) return;
    setTimeout(async () => {
      const batch = queue;
      queue = [];
      const paths = [...new Set(batch.map((r) => r.path))];
      try {
        if (isNodeApiMode()) {
          const urls = await nodeApi.projects.signReadUrls(paths);
          const origin = getApiBaseUrl().replace(/\/api\/v1$/, '');
          for (const r of batch) {
            const found = urls.find((u) => u.path === r.path)?.signedUrl;
            r.resolve(found ? (found.startsWith('http') ? found : `${origin}${found}`) : '');
          }
          return;
        }
        const result = await createClient()?.storage.from('unit-media').createSignedUrls(paths, 600);
        for (const r of batch) r.resolve(result?.data?.[paths.indexOf(r.path)]?.signedUrl || '');
      } catch {
        batch.forEach((r) => r.resolve(''));
      }
    }, 25);
  });
}

export function Preview({ path, alt, full = false }: { path: string; alt: string; full?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [src, setSrc] = useState<string>();
  const key = full ? path : path + '.thumb.webp';
  useEffect(() => {
    let active = true;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      observer.disconnect();
      signed(key).then((url) => {
        if (active) setSrc(url);
      });
    });
    observer.observe(ref.current!);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [key]);
  return (
    <span
      ref={ref}
      className="relative grid size-full place-items-center overflow-hidden rounded-lg bg-muted text-muted-foreground"
    >
      {src ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          onError={() => setSrc('')}
          className={'size-full ' + (full ? 'object-contain' : 'object-cover')}
        />
      ) : src === '' ? (
        <span className="text-xs">Unavailable</span>
      ) : (
        <Camera size={18} />
      )}
      {videoItem(path) && <Play className="absolute size-7 rounded-full bg-black/65 p-1.5 text-white" />}
    </span>
  );
}

function LocalPreview({ file }: { file: File }) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    const url = URL.createObjectURL(file);
    ref.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return videoItem(file) ? (
    <Film className="m-auto text-primary" />
  ) : (
    <img ref={ref} alt="" className="size-full object-cover" loading="lazy" />
  );
}

export function MediaPicker({
  items,
  change,
  busy,
  progress,
}: {
  items: MediaItem[];
  change: (items: MediaItem[]) => void;
  busy: boolean;
  progress: string;
}) {
  const [error, setError] = useState('');
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-2 text-xs">
      <legend className="mb-2 font-semibold">Photos and videos</legend>
      <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-primary/50 bg-primary/5 p-3 hover:bg-primary/10 focus-within:ring-2 focus-within:ring-primary">
        <Camera size={20} className="shrink-0 text-primary" />
        <span>
          <strong>Choose files</strong>
          <span className="mt-1 block text-muted-foreground">
            Up to 12 photos (20 MB each) and 2 videos (200 MB, 2 min each)
          </span>
        </span>
        <input
          className="sr-only"
          aria-label="Upload photos and videos"
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
          onChange={(e) => {
            const next = [...items, ...Array.from(e.target.files ?? [])];
            e.target.value = '';
            const message = validateFiles(next);
            setError(message || '');
            if (!message) change(next);
          }}
        />
      </label>
      <p className="text-muted-foreground">
        JPG, PNG, WebP · MP4, MOV, WebM. Videos must fit 40 MB after optimization.
      </p>
      {items.length > 0 && (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {items.map((item, i) => (
            <div
              key={i}
              title={typeof item === 'string' ? 'Saved media' : item.name}
              className="relative flex aspect-square min-w-0 overflow-hidden rounded-lg bg-muted"
            >
              {typeof item === 'string' ? (
                <Preview key={item} path={item} alt={'File ' + (i + 1)} />
              ) : (
                <LocalPreview file={item} />
              )}
              <button
                type="button"
                aria-label={'Remove file ' + (i + 1)}
                onClick={() => change(items.filter((_, n) => n !== i))}
                className="absolute right-1 top-1 rounded-full bg-black/70 p-1 text-white"
              >
                <X size={15} />
              </button>
              {i === 0 ? (
                <span className="absolute bottom-1 left-1 rounded bg-primary px-1.5 py-1 text-primary-foreground">
                  Cover
                </span>
              ) : (
                <button
                  type="button"
                  aria-label={'Set file ' + (i + 1) + ' as cover'}
                  title="Set as cover"
                  className="absolute bottom-1 left-1 rounded bg-black/70 p-1 text-white"
                  onClick={() => change([item, ...items.filter((_, n) => n !== i)])}
                >
                  <Star size={15} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {progress && (
        <p role="status" className="animate-pulse font-medium text-primary">
          {progress}
        </p>
      )}
    </fieldset>
  );
}

function Video({ path }: { path: string }) {
  const [src, setSrc] = useState('');
  const [error, setError] = useState(false);
  return src && !error ? (
    <video
      className="size-full"
      controls
      playsInline
      autoPlay
      preload="none"
      src={src}
      onError={() => setError(true)}
    />
  ) : (
    <button
      type="button"
      className="relative size-full"
      onClick={async () => {
        const url = await signed(path);
        setError(!url);
        setSrc(url);
      }}
      aria-label="Play video"
    >
      <Preview path={path} alt="Video preview" />
      {error && (
        <span className="absolute inset-x-0 bottom-0 bg-black/70 p-2 text-white">
          Cannot play video. Tap to retry.
        </span>
      )}
    </button>
  );
}

export function Gallery({ paths, links = [] }: { paths: string[]; links?: string[] }) {
  const [i, choose] = useState(0);
  const path = paths[i],
    link = links[i - paths.length];
  const count = paths.length + links.length;
  return (
    <div className="min-w-0 space-y-2">
      <div className="aspect-video max-h-[48dvh] overflow-hidden rounded-xl bg-muted">
        {path ? (
          videoItem(path) ? (
            <Video key={path} path={path} />
          ) : (
            <Preview key={path} path={path} alt={'Photo ' + (i + 1)} full />
          )
        ) : (
          <img
            className="size-full object-contain"
            src={link}
            alt="Property"
            referrerPolicy="no-referrer"
          />
        )}
      </div>
      {count > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {[...paths, ...links].map((p, n) => (
            <button
              type="button"
              aria-pressed={i === n}
              aria-label={'View file ' + (n + 1)}
              key={p}
              onClick={() => choose(n)}
              className="h-10 w-14 rounded-lg bg-muted text-xs ring-primary aria-pressed:ring-2"
            >
              {n < paths.length ? <Preview path={p} alt="" /> : n + 1}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function InventoryMedia({
  id,
  cover,
  title,
  project = false,
}: {
  id: string;
  cover: string;
  title: string;
  project?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="relative block h-32 w-full"
        aria-label={'View media for ' + title}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
      >
        <Preview key={cover} path={cover} alt={title} />
        <span className="absolute bottom-2 right-2 rounded bg-black/70 px-2 py-1 text-xs text-white">
          View gallery
        </span>
      </button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent onClick={(e) => e.stopPropagation()} className="sm:max-w-2xl">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>Photos and videos</DialogDescription>
            <MappedGallery id={id} links={[]} project={project} />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

export function MappedGallery({
  id,
  links,
  project = false,
}: {
  id: string;
  links: string[];
  project?: boolean;
}) {
  const [paths, setPaths] = useState<string[]>();
  useEffect(() => {
    let active = true;
    createClient()
      ?.from(project ? 'project_media' : 'units')
      .select('media')
      .eq('id', id)
      .single()
      .then(({ data }) => {
        if (active) setPaths(data?.media ?? []);
      });
    return () => {
      active = false;
    };
  }, [id, project]);
  return paths?.length ? (
    <Gallery paths={paths} links={links} />
  ) : (
    <p className="text-sm text-muted-foreground">{paths ? 'Media unavailable' : 'Loading gallery…'}</p>
  );
}
