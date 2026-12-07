'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatAgencyCode } from '@/lib/agencies/onboarding';

export function AgencyCode({ code }: { code: string }) {
  const value = formatAgencyCode(code);
  const [message, setMessage] = useState('');

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(value);
      setMessage('Code copied.');
    } catch {
      setMessage('Select and copy the code from the field.');
    }
  }

  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      <Input aria-label="Agency code" value={value} readOnly className="w-56 font-mono tracking-wider" onFocus={(event) => event.target.select()} />
      <Button type="button" variant="outline" onClick={copyCode}>Copy code</Button>
    </div>
    {message && <p role="status" className="text-xs text-muted-foreground">{message}</p>}
  </div>;
}
