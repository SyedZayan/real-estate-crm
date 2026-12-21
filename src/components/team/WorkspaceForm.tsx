'use client';

import { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Eye, EyeOff, Mail } from 'lucide-react';
import { apiRequest } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import OfficeLink from './OfficeLink';

type Availability = { open: boolean; approval: boolean };
type Registration = { code: string; pending?: boolean };

export default function WorkspaceForm({ onCreate }: { onCreate?: (code: string) => void }) {
  const [availability, setAvailability] = useState<Availability>();
  const [sent, setSent] = useState('');
  const [local, setLocal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [show, setShow] = useState(false);
  const [created, setCreated] = useState<Registration>();
  const [details, setDetails] = useState({
    company: '',
    branch: '',
    director: '',
    email: '',
    password: '',
  });
  const branch = !!onCreate;
  useEffect(() => {
    if (branch) return;
    const controller = new AbortController();
    apiRequest<Availability>('/registration', {
      root: true,
      auth: false,
      signal: controller.signal,
    })
      .then(setAvailability)
      .catch(() => {
        if (!controller.signal.aborted)
          setError('Could not check registration. Check your connection and try again.');
      });
    return () => controller.abort();
  }, [branch]);

  if (created)
    return (
      <section className="space-y-5" role="status">
        <CheckCircle2 className="size-10 text-teal-600" />
        <h1 className="text-2xl font-bold">
          {created.pending ? 'Your request is in review' : 'Your company is ready'}
        </h1>
        <p className="text-sm text-muted-foreground">
          {created.pending
            ? 'Your email is verified. Save your sign-in link and use it after NestCRM approves your company. You only need to register once.'
            : 'Save this link for your team. Sign in with the email and password you just chose.'}
        </p>
        <OfficeLink code={created.code} />
        <a
          className="block rounded-xl bg-primary py-3 text-center text-sm font-semibold text-primary-foreground"
          href={'/login?w=' + created.code + '&welcome=1'}
        >
          {created.pending ? 'Go to sign in' : 'Sign in to your company'}
        </a>
      </section>
    );
  if (!branch && !availability)
    return (
      <div role="status" className="space-y-3 text-sm">
        {error || 'Checking registration…'}
        {error && <Button onClick={() => location.reload()}>Try again</Button>}
      </div>
    );
  if (!branch && !availability?.open)
    return (
      <section className="space-y-3">
        <h1 className="text-xl font-bold">Company registration is closed</h1>
        <p className="text-sm text-muted-foreground">
          Contact NestCRM to set up a company. Joining an existing team? Open the invitation from
          your director.
        </p>
      </section>
    );

  async function send() {
    const email = details.email.trim();
    const delivery = await apiRequest<{ local: boolean }>('/auth/code', {
      root: true,
      auth: false,
      method: 'POST',
      body: JSON.stringify({ email, purpose: 'company' }),
    });
    setLocal(delivery.local);
    setSent(email);
  }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const element = event.currentTarget;
    const form = new FormData(element);
    setBusy(true);
    setError('');
    try {
      if (!branch && (!sent || (event.nativeEvent as SubmitEvent).submitter?.id === 'resend')) {
        await send();
        if (sent) element.reset();
        return;
      }
      const { company, branch: office, director, email, password } = details;
      const data = branch
        ? { branch: office, director, email }
        : { company, director, email: sent, password, verification: form.get('verification') };
      const result = await apiRequest<Registration>(branch ? '/branches' : '/companies', {
        auth: branch,
        root: !branch,
        method: 'POST',
        body: JSON.stringify(data),
      });
      if (onCreate) return onCreate(result.code);
      setDetails({ ...details, password: '' });
      setCreated(result);
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  }
  function field(name: keyof typeof details, title: string, hint: string, autocomplete: string) {
    const password = name === 'password';
    return (
      <div className="space-y-1.5">
        <label className="text-sm font-medium" htmlFor={'office-' + name}>
          {title}
        </label>
        <div className="relative">
          <Input
            id={'office-' + name}
            name={name}
            value={details[name]}
            required
            disabled={busy}
            onChange={(e) => setDetails({ ...details, [name]: e.target.value })}
            type={password && !show ? 'password' : name === 'email' ? 'email' : 'text'}
            autoComplete={autocomplete}
            minLength={password ? 14 : 2}
            maxLength={password ? 128 : name === 'email' ? 254 : 90}
            pattern={!password && name !== 'email' ? '.*\\S.*\\S.*' : undefined}
            placeholder={hint}
            className={password ? 'pr-11' : ''}
          />
          {password && (
            <button
              type="button"
              aria-label={show ? 'Hide password' : 'Show password'}
              className="absolute inset-y-0 right-0 px-3 text-muted-foreground"
              onClick={() => setShow(!show)}
            >
              {show ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          )}
        </div>
        {password && (
          <p className="text-xs text-muted-foreground">
            Use at least 14 characters. A short phrase works well.
          </p>
        )}
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      {!branch && (
        <header className="space-y-3">
          <div className="flex gap-1.5" aria-hidden>
            <span className="h-1 flex-1 rounded bg-primary" />
            <span className={'h-1 flex-1 rounded ' + (sent ? 'bg-primary' : 'bg-muted')} />
          </div>
          <p className="text-xs font-semibold text-primary">Step {sent ? 2 : 1} of 2</p>
          <h1 className="text-2xl font-bold tracking-tight">
            {sent ? 'Check your email' : 'Create your company'}
          </h1>
          <p className="text-sm text-muted-foreground">
            {sent ? (
              <>
                {local
                  ? 'In local testing, open the newest file in your home folder under .nestcrm/outbox.'
                  : 'Enter the code sent to'}{' '}
                <strong className="break-all">{sent}</strong>. The code expires in 10 minutes.
              </>
            ) : (
              <>
                You’ll manage the head office. You can invite your team later.
                {availability?.approval ? ' NestCRM reviews new companies before sign-in.' : ''}
              </>
            )}
          </p>
        </header>
      )}
      {!sent ? (
        <>
          {branch
            ? field('branch', 'Branch name', 'Clifton', 'off')
            : field('company', 'Company name', 'Your agency', 'organization')}
          {field('director', branch ? 'Director name' : 'Your name', 'Full name', 'name')}
          {field('email', branch ? 'Director email' : 'Work email', 'name@company.com', 'email')}
          {!branch && field('password', 'Create a password', 'Your password', 'new-password')}
        </>
      ) : (
        <div className="space-y-2">
          <label htmlFor="verification" className="text-sm font-medium">
            8-digit verification code
          </label>
          <Input
            id="verification"
            name="verification"
            autoFocus
            required
            autoComplete="one-time-code"
            inputMode="numeric"
            maxLength={8}
            pattern="[0-9]{8}"
            className="h-12 text-center text-lg tracking-[0.28em]"
          />
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <Button className="w-full h-11" type="submit" disabled={busy}>
        {!branch && !sent && <Mail />}
        {busy
          ? 'Please wait…'
          : branch
            ? 'Create branch'
            : sent
              ? availability?.approval
                ? 'Verify and request approval'
                : 'Create company'
              : 'Send code'}
        <ArrowRight />
      </Button>
      {sent && (
        <div className="flex justify-between text-sm font-medium text-primary">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setSent('');
              setShow(false);
              setError('');
            }}
          >
            Edit details
          </button>
          <button type="submit" id="resend" formNoValidate disabled={busy}>
            Resend code
          </button>
        </div>
      )}
    </form>
  );
}
