'use client';
import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { apiRequest } from '@/lib/api/client';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
type Info = {
  recovered?: boolean;
  mfa: boolean;
  sessions: number;
  events: { event: string; recorded_at: string }[];
};
export default function Security() {
  const [data, show] = useState<Info>(),
    [error, fail] = useState(''),
    [busy, start] = useState(false),
    [secret, setSecret] = useState(''),
    [recovery, save] = useState(''),
    [password, setPassword] = useState(''),
    [code, setCode] = useState('');
  async function run(action?: string) {
    start(true);
    fail('');
    try {
      if (action) {
        const result = await apiRequest<{ secret?: string; recovery?: string }>('/auth/security', {
          method: 'POST',
          body: JSON.stringify(action === 'others' ? { action } : { action, password, code }),
        });
        if (action !== 'others') {
          setSecret(result.secret || '');
          save(result.recovery || '');
          setCode('');
          if (!result.secret) setPassword('');
        }
      }
      show(await apiRequest<Info>('/auth/security'));
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Try again.');
    } finally {
      start(false);
    }
  }
  return (
    <section className="rounded-2xl border bg-card p-5 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <ShieldCheck className="size-10 rounded-xl bg-primary p-2 text-primary-foreground" />
        <div className="mr-auto">
          <h2 className="font-semibold">Account security</h2>
          <p className="text-xs text-muted-foreground">Two-step verification and active sessions</p>
        </div>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => {
            if (data) {
              show(undefined);
              setPassword('');
              setCode('');
              setSecret('');
              save('');
            } else void run();
          }}
        >
          {data ? 'Close' : 'Manage security'}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {data && (
        <div className="grid gap-6 border-t pt-5 md:grid-cols-2">
          <form
            className="min-w-0 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void run(data.mfa ? 'disable' : secret ? 'enable' : 'begin');
            }}
          >
            <h3 className="text-sm font-semibold">
              Authenticator app · {data.mfa ? 'Enabled' : 'Off'}
            </h3>
            {recovery && (
              <div className="rounded-xl bg-muted p-3 text-sm">
                Store this single-use recovery code somewhere safe. It will only appear once.
                <code className="block break-all select-all mt-2">{recovery}</code>
              </div>
            )}
            {secret && (
              <div className="rounded-xl bg-muted p-3 text-sm">
                <ol className="list-decimal pl-5 space-y-2">
                  <li>
                    Open your authenticator app and choose Add account, then Enter a setup key.
                  </li>
                  <li>
                    Name it NestCRM and choose Time-based. Enter this private key.
                    <code className="block break-all select-all mt-2 font-semibold">{secret}</code>
                  </li>
                  <li>
                    Enter the six digits from the app below within 10 minutes. Keep the key private.
                  </li>
                </ol>
              </div>
            )}
            <Input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Current password"
              aria-label="Current password"
            />
            {data.recovered && (
              <p className="text-sm">
                You used a recovery code. Disable verification with your password, then set up your
                new authenticator.
              </p>
            )}
            {(secret || (data.mfa && !data.recovered)) && (
              <Input
                required
                value={code}
                onChange={(e) => setCode(e.target.value.trim())}
                autoComplete="one-time-code"
                inputMode="numeric"
                maxLength={6}
                pattern="[0-9]{6}"
                placeholder="6 digits from your app"
                aria-label="Authenticator code"
              />
            )}
            <Button disabled={busy} type="submit">
              {data.mfa
                ? 'Disable two-step verification'
                : secret
                  ? 'Confirm setup'
                  : 'Set up authenticator'}
            </Button>
          </form>
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">Active sessions · {data.sessions}</h3>
            <Button
              disabled={busy || data.sessions < 2}
              variant="outline"
              onClick={() => run('others')}
            >
              Sign out other devices
            </Button>
            {data.events.map((item, index) => (
              <div className="flex flex-wrap justify-between gap-1 text-xs" key={index}>
                <span>{item.event}</span>
                <time className="text-muted-foreground">
                  {new Date(item.recorded_at).toLocaleString()}
                </time>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
