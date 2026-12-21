'use client';
import { useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function OfficeLink({ code, setup = false }: { code: string; setup?: boolean }) {
  const [status, set] = useState('');
  const link = location.origin + '/login?w=' + encodeURIComponent(code) + (setup ? '&setup=1' : '');
  return (
    <div className="min-w-0 space-y-2 rounded-xl border bg-muted/40 p-4 text-sm">
      <p className="font-semibold">{setup ? 'Director setup link' : 'Team sign-in link'}</p>
      <p className="select-all break-all text-muted-foreground">{link}</p>
      <Button
        variant="outline"
        size="sm"
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(link);
            set('Copied');
          } catch {
            set('Select and copy the link above.');
          }
        }}
      >
        {status === 'Copied' ? <Check /> : <Copy />}
        {status === 'Copied' ? 'Copied' : 'Copy link'}
      </Button>
      {status && (
        <span className="sr-only" role="status">
          {status}
        </span>
      )}
      {status && status !== 'Copied' && <p>{status}</p>}
    </div>
  );
}
