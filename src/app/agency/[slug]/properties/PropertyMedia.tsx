'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { createClient } from '@/lib/supabase/client';

const extensions: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'video/mp4': 'mp4', 'video/webm': 'webm',
};

export function PropertyMediaUpload({ folder }: { folder: string }) {
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState({ error: false, text: '' });
  const router = useRouter();

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const uploadFile = new FormData(form).get('file');
    if (!(uploadFile instanceof File) || !uploadFile.size || !extensions[uploadFile.type] || uploadFile.size > 25 * 1024 * 1024) {
      setFeedback({ error: true, text: 'Choose a supported photo or video up to 25 MB.' });
      return;
    }
    const supabase = createClient();
    if (!supabase) {
      setFeedback({ error: true, text: 'Uploads are temporarily unavailable.' });
      return;
    }
    setPending(true);
    setFeedback({ error: false, text: '' });
    try {
      const name = crypto.randomUUID() + '.' + extensions[uploadFile.type];
      const { error } = await supabase.storage.from('property-media').upload(folder + '/' + name, uploadFile, { contentType: uploadFile.type });
      if (error) throw error;
      form.reset();
      setFeedback({ error: false, text: 'File added.' });
      router.refresh();
    } catch {
      setFeedback({ error: true, text: 'Could not upload the file. Check your connection and try again.' });
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={upload} className="space-y-3">
      <label className="block space-y-1 text-sm">
        <span>Add a photo or video</span>
        <Input type="file" name="file" accept={Object.keys(extensions).join(',')} disabled={pending} required />
      </label>
      <p className="text-xs text-muted-foreground">JPG, PNG, WebP, MP4 or WebM. Up to 25 MB per file.</p>
      <Button type="submit" disabled={pending}>{pending ? 'Uploading…' : 'Upload file'}</Button>
      {feedback.text && <p role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'text-sm text-destructive' : 'text-sm'}>{feedback.text}</p>}
    </form>
  );
}
