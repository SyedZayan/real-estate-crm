'use client';

import { useActionState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
      {state.code && (
        <label className="block space-y-1 text-sm">
          <span>Share this code privately. It expires in seven days.</span>
          <Input value={state.code} readOnly onFocus={(event) => event.target.select()} />
        </label>
      )}
    </form>
  );
}

export function AgencySubmit({ children, pending }: { children: ReactNode; pending: boolean }) {
  return <Button type="submit" disabled={pending}>{pending ? 'Please wait…' : children}</Button>;
}
