'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { crmService } from '@/lib/crm-service';
import { getApiToken, isNodeApiMode, setApiToken } from '@/lib/api/client';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const setupKey = 'nestcrm-password-setup';

async function startSession() {
  if (isNodeApiMode()) {
    if (!getApiToken()) return '';
    try {
      await crmService.restoreProfile('');
      return '';
    } catch {
      setApiToken(null);
      return '';
    }
  }
  const client = createClient();
  if (!client) return '';
  const params = new URLSearchParams(window.location.hash.slice(1));
  const flow = params.get('type');
  const setup = flow === 'invite' || flow === 'recovery';
  const access = params.get('access_token');
  const refresh = params.get('refresh_token');
  if (setup) window.history.replaceState(null, '', window.location.pathname);
  const { data: { session } } = await client.auth.getSession();
  if (setup) {
    if (!access || !refresh) throw Error('This link is incomplete. Request a fresh link.');
    if (session && session.access_token !== access) {
      throw Error('Sign out of the existing account before opening the invitation.');
    }
    const { data, error } = await client.auth.setSession({ access_token: access, refresh_token: refresh });
    if (error || !data.user) throw Error('This link has expired. Request a fresh link.');
    sessionStorage.setItem(setupKey, data.user.id);
  } else if (!session) {
    return '';
  }
  const { data: { user } } = await client.auth.getUser();
  if (!user) return '';
  const profile = await crmService.restoreProfile(user.id);
  return sessionStorage.getItem(setupKey) === user.id ? profile.email : '';
}

export function SessionGate({children}:{children:React.ReactNode}) {
  const path=usePathname();
  if(/^\/share\/[0-9a-f-]{36}\/?$/i.test(path))return <>{children}</>;
  return <PrivateSession>{children}</PrivateSession>;
}

function PrivateSession({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const path = usePathname();
  const router = useRouter();
  const startup = useRef<Promise<string> | null>(null);

  useEffect(() => {
    let active = true;
    startup.current ??= startSession();
    startup.current.then(address => {
      if (!active) return;
      setEmail(address);
      setReady(true);
    }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, []);

  const needsLogin = ready && path !== '/login' && !crmService.isAuthenticated();
  useEffect(() => {
    if (needsLogin) router.replace('/login');
  }, [needsLogin, router]);

  async function exit() {
    await crmService.logout();
    sessionStorage.removeItem(setupKey);
    window.location.replace('/login');
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password'));
    if (password !== form.get('confirm')) return setError('Passwords do not match.');
    setBusy(true);
    try {
      const client = createClient();
      if (!client) throw Error();
      const { data } = await client.auth.getUser();
      if (data.user?.id !== sessionStorage.getItem(setupKey)) throw Error();
      const { error } = await client.auth.updateUser({ password });
      if (error) return setError(error.message);
      sessionStorage.removeItem(setupKey);
      window.location.replace('/properties');
    } catch {
      setError('Could not save the password. Check your connection and session.');
    } finally {
      setBusy(false);
    }
  }

  if (email || error) return (
    <main className="grid min-h-dvh place-items-center bg-muted p-4">
      <form className="w-full max-w-sm space-y-4 rounded-2xl border bg-card p-6 shadow-sm" onSubmit={submit}>
        <h1 className="text-xl font-semibold">{email ? 'Set your NestCRM password' : 'Sign-in issue'}</h1>
        {email && <>
          <p className="text-sm text-muted-foreground">{email}</p>
          <label className="block text-sm">New password
            <Input name="password" type="password" autoComplete="new-password" required minLength={10} placeholder="At least 10 characters" />
          </label>
          <label className="block text-sm">Confirm password
            <Input name="confirm" type="password" autoComplete="new-password" required minLength={10} />
          </label>
          <Button type="submit" className="w-full" disabled={busy}>Save and open inventory</Button>
        </>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!email && <Button type="button" onClick={() => window.location.reload()}>Retry</Button>}
        <Button type="button" variant="outline" onClick={exit}>Sign out</Button>
      </form>
    </main>
  );
  if (!ready || needsLogin) return <main className="m-auto text-sm">Checking your session…</main>;
  return children;
}
