'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import { useWorkspaceSync } from '@/lib/live';
import { usePathname, useRouter } from 'next/navigation';
import { crmService } from '@/lib/crm-service';

import { workspace, apiRequest, getApiToken, setApiToken } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const setupKey = () => 'nestcrm-password-setup:' + workspace();

async function startSession() {
  if (location.pathname === '/login') {
    const target = new URLSearchParams(location.search).get('w');
    if (target !== null) sessionStorage.setItem('nest-workspace', target);
    else if (new URLSearchParams(location.hash.slice(1)).has('activate')) {
      // Earlier main-office invitations omitted the office parameter.
      sessionStorage.setItem('nest-workspace', 'main');
    }
  }
  if (!sessionStorage.getItem('nest-workspace') && !location.hash && !location.search) {
    try {
      const saved = localStorage.getItem('nest-last-office');
      if (saved && /^[a-z][a-z0-9-]{2,31}$/.test(saved))
        sessionStorage.setItem('nest-workspace', saved);
    } catch {}
  }
  const token = new URLSearchParams(location.hash.slice(1)).get('activate');
  if (token) {
    if (getApiToken()) throw Error('Sign out before opening a new registration link.');
    sessionStorage.setItem(setupKey(), token);
    window.history.replaceState(null, '', location.pathname);
  }
  if (sessionStorage.getItem(setupKey()))
    return 'Choose a password. Your director will review your request before you can sign in.';
  if (getApiToken()) {
    try {
      await crmService.restoreProfile('');
    } catch {
      setApiToken(null);
    }
  }
  return '';
}

export function SessionGate({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  if (path === '/platform' || path === '/register' || path === '/portal') return <>{children}</>;
  if (/^\/share\/[0-9a-f-]{36}\/?$/i.test(path)) return <>{children}</>;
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
    startup.current
      .then((address) => {
        if (!active) return;
        setEmail(address);
        setReady(true);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);

  const access = useWorkspaceSync(ready && !email && path !== '/login' && crmService.isAuthenticated());
  const needsLogin = ready && !email && path !== '/login' && !crmService.isAuthenticated();
  useEffect(() => {
    if (needsLogin) router.replace('/login');
  }, [needsLogin, router]);

  async function exit() {
    await crmService.logout();
    sessionStorage.removeItem(setupKey());
    window.location.replace('/login');
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password'));
    if (password !== form.get('confirm')) return setError('Passwords do not match.');
    setBusy(true);
    try {
      await apiRequest('/auth/activate', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({ password, token: sessionStorage.getItem(setupKey()) }),
      });
      sessionStorage.removeItem(setupKey());
      window.location.replace('/login?registered=1');
    } catch {
      setError(
        'Check your connection and try again. If this invitation has expired or was already used, ask your director for a new link.',
      );
    } finally {
      setBusy(false);
    }
  }

  if (email || error)
    return (
      <main className="grid min-h-dvh place-items-center bg-muted p-4">
        <form
          className="w-full max-w-sm space-y-4 rounded-2xl border bg-card p-6 shadow-sm"
          onSubmit={submit}
        >
          <h1 className="text-xl font-semibold">
            {email ? 'Set your NestCRM password' : 'Sign-in issue'}
          </h1>
          {email && (
            <>
              <p className="text-sm text-muted-foreground">{email}</p>
              <label className="block text-sm">
                New password
                <Input
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={10}
                  maxLength={128}
                  placeholder="At least 10 characters"
                />
              </label>
              <label className="block text-sm">
                Confirm password
                <Input
                  name="confirm"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={10}
                  maxLength={128}
                />
              </label>
              <Button type="submit" className="w-full" disabled={busy}>
                Save and request approval
              </Button>
            </>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {!email && (
            <Button type="button" onClick={() => window.location.reload()}>
              Retry
            </Button>
          )}
          <Button type="button" variant="outline" onClick={exit}>
            Sign out
          </Button>
        </form>
      </main>
    );
  if (!ready || needsLogin) return <main className="m-auto text-sm">Checking your session…</main>;
  return <Fragment key={access}>{children}</Fragment>;
}
