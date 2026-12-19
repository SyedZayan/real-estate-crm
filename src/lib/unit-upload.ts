import { createClient } from '@/lib/supabase/client';
import { getApiBaseUrl, isNodeApiMode } from '@/lib/api/client';
import { nodeApi } from '@/lib/api';

export type MediaItem = File | string;
export const videoItem = (item: MediaItem) =>
  typeof item === 'string' ? /\.(mp4|webm)$/.test(item) : item.type.startsWith('video/');
const MB = 1024 * 1024;
export function validateFiles(items: MediaItem[]) {
  const videos = items.filter(videoItem).length;
  if (videos > 2 || items.length - videos > 12) return 'Choose up to 12 photos and 2 videos.';
  for (const item of items) {
    if (typeof item === 'string') continue;
    if (!/^(image\/(jpeg|png|webp)|video\/(mp4|webm|quicktime))$/.test(item.type))
      return 'Use JPG, PNG, WebP, MP4, MOV or WebM.';
    if (item.size > (videoItem(item) ? 200 : 20) * MB || !item.size)
      return 'Choose photos up to 20 MB and videos up to 200 MB.';
  }
}

async function webp(source: CanvasImageSource, w: number, h: number, edge: number, quality: number) {
  const scale = Math.min(1, edge / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', quality),
  );
  canvas.width = canvas.height = 0;
  if (blob?.type !== 'image/webp') throw Error('This browser cannot prepare WebP photos.');
  return blob;
}

async function prepare(file: File, report: (text: string) => void) {
  if (!videoItem(file)) {
    const image = await createImageBitmap(file);
    try {
      const { width: w, height: h } = image;
      const thumb = await webp(image, w, h, 360, 0.72);
      const body = await webp(image, w, h, 1920, 0.82);
      return { thumb, body, ext: 'webp' };
    } finally {
      image.close();
    }
  }
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  const url = URL.createObjectURL(file);
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Video preview timed out. Try an H.264 MP4.')), 20000);
      video.onloadeddata = () => {
        clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timer);
        reject(Error('Cannot open this video. Try an H.264 MP4.'));
      };
      video.src = url;
    });
    if (!Number.isFinite(video.duration) || video.duration > 120)
      throw Error('Use a video up to 2 minutes long.');
    const w = video.videoWidth,
      h = video.videoHeight;
    const thumb = await webp(video, w, h, 360, 0.72);
    const original = { thumb, body: file, ext: file.type === 'video/mp4' ? 'mp4' : 'webm' };
    const usable = file.type !== 'video/quicktime' && file.size <= 40 * MB;
    if (usable && file.size <= 5 * MB && Math.max(w, h) <= 1280) return original;
    try {
      const { Input, BlobSource, ALL_FORMATS, Output, BufferTarget, Mp4OutputFormat, Conversion } =
        await import('mediabunny');
      const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
      try {
        const target = new BufferTarget();
        const output = new Output({ target, format: new Mp4OutputFormat({ fastStart: 'in-memory' }) });
        const scale = Math.min(1, 1280 / Math.max(w, h));
        const conversion = await Conversion.init({
          input,
          output,
          video: {
            codec: 'avc',
            width: Math.max(2, Math.round((w * scale) / 2) * 2),
            height: Math.max(2, Math.round((h * scale) / 2) * 2),
            fit: 'contain',
            bitrate: 1900000,
            forceTranscode: true,
          },
          audio: { codec: 'aac', bitrate: 96000 },
        });
        if (!conversion.isValid || conversion.discardedTracks.length) throw Error();
        conversion.onProgress = (p) => report('Optimizing video ' + Math.round(p * 100) + '%');
        await conversion.execute();
        if (!target.buffer || target.buffer.byteLength > 40 * MB) throw Error();
        if (usable && target.buffer.byteLength >= file.size) return original;
        return { thumb, body: new Blob([target.buffer], { type: 'video/mp4' }), ext: 'mp4' };
      } finally {
        input.dispose();
      }
    } catch {
      if (usable) return original;
      throw Error('Video compression unavailable. Choose an MP4 or WebM up to 40 MB.');
    }
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

export async function saveWithMedia<T>(
  items: MediaItem[],
  previous: string[],
  project: string,
  report: (text: string) => void,
  save: (paths: string[]) => Promise<T>,
) {
  const invalid = validateFiles(items);
  if (invalid) throw Error(invalid);
  const useNode = isNodeApiMode();
  const storage = useNode ? null : createClient()?.storage.from('unit-media');
  if (!useNode && !storage && items.length) throw Error('Connect Supabase to upload files.');
  const staged: string[] = [],
    paths: string[] = [];
  // The database also prevents deletion of linked files if the save response is lost.
  async function cleanup(keys: string[]) {
    if (!keys.length || !storage) return;
    try {
      const { error } = await storage.remove(keys);
      if (error) console.warn('Media cleanup failed', error.message);
    } catch {
      console.warn('Storage unavailable for cleanup');
    }
  }
  try {
    for (const item of items) {
      if (typeof item === 'string') {
        paths.push(item);
        continue;
      }
      const position = paths.length + 1 + ' of ' + items.length;
      report('Preparing ' + position);
      const { body, thumb, ext } = await prepare(item, report);
      const path = project + '/' + crypto.randomUUID() + '.' + ext;
      report('Uploading ' + position + ' · ' + (body.size / MB).toFixed(2) + ' MB');
      for (const [key, blob] of [
        [path, body],
        [path + '.thumb.webp', thumb],
      ] as const) {
        staged.push(key);
        if (useNode) {
          const { uploadUrl } = await nodeApi.projects.signUploadUrl({
            filename: key.split('/').pop() || 'upload.bin',
            content_type: blob.type || 'application/octet-stream',
            unit_id: project,
          });
          const origin = getApiBaseUrl().replace(/\/api\/v1$/, '');
          const fullUrl = uploadUrl.startsWith('http') ? uploadUrl : `${origin}${uploadUrl}`;
          const res = await fetch(fullUrl, {
            method: 'PUT',
            headers: { 'Content-Type': blob.type || 'application/octet-stream' },
            body: blob,
          });
          if (!res.ok) throw Error('Upload failed.');
          continue;
        }
        const { error } = await storage!.upload(key, blob, {
          contentType: blob.type,
          cacheControl: '3600',
          upsert: false,
        });
        if (error) throw Error('Upload failed. Check storage setup, project access and connection.');
      }
      paths.push(path);
    }
    report('Saving unit…');
    const result = await save(paths);
    await cleanup(previous.filter((p) => !paths.includes(p)).flatMap((p) => [p, p + '.thumb.webp']));
    return result;
  } catch (error) {
    await cleanup(staged);
    throw error;
  } finally {
    report('');
  }
}
