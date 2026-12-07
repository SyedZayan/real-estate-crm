'use client';

import { useActionState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import type { FormResult } from './actions';

export function AgencyForm({ action, children }: {
  action: (state: FormResult, form: FormData) => Promise<FormResult>;
  children: (pending: boolean) => ReactNode;
}) {
  const [state, submit, pending] = useActionState(action, {});

  return (
    <form action={submit} className="space-y-4">
      {children(pending)}
      {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      {state.message && <p role="status" className="text-sm text-primary">{state.message}</p>}
    </form>
  );
}

export function AgencySubmit({ children, pending }: { children: ReactNode; pending: boolean }) {
  return <Button type="submit" disabled={pending}>{pending ? 'Please wait…' : children}</Button>;
}
