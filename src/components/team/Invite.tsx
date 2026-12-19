import { useRef, useState } from 'react';
import { Check, Copy, ExternalLink, Link2, Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { gmailDraft, registrationLink } from '@/lib/registration-link';

export function Invite({
  close,
  saved,
  direct,
}: {
  close: () => void;
  saved: () => void;
  direct: boolean;
}) {
  const [busy, start] = useState(false);
  const [error, fail] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [link, setLink] = useState<URL>();
  const [copied, setCopied] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const local = link && /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])$/.test(link.hostname);

  function generate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    fail('');
    setCopied(false);
    try {
      setLink(registrationLink(name, email, window.location.origin));
    } catch {
      fail('Check the CRM web address before generating a link.');
    }
  }

  async function copy() {
    if (!link) return;
    fail('');
    try {
      await navigator.clipboard.writeText(link.href);
      setCopied(true);
    } catch {
      field.current?.select();
      fail('The link is selected. Copy it manually to share it.');
    }
  }

  async function sendDirectly() {
    start(true);
    fail('');
    try {
      const response = await fetch('/api/team/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email }),
      });
      const result = await response.json();
      if (!response.ok || !result.sent) {
        fail(result.error || 'Could not send invitation.');
        return;
      }
      saved();
    } catch {
      fail('Invitation could not be confirmed. Refresh the team before retrying.');
    } finally {
      start(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{link ? 'Registration link ready' : 'Invite a representative'}</DialogTitle>
          <DialogDescription>
            {link
              ? 'Copy the link or open a draft in Gmail. Review the sender and recipient before sending.'
              : 'Create a personal registration link. You’ll approve project access after email verification.'}
          </DialogDescription>
        </DialogHeader>
        {!link ? (
          <form onSubmit={generate} className="space-y-4 text-xs">
            <label className="block font-medium">
              Full name
              <Input
                autoComplete="off"
                required
                maxLength={100}
                className="mt-1.5"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label className="block font-medium">
              Work email
              <Input
                type="email"
                autoComplete="off"
                required
                maxLength={254}
                className="mt-1.5"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <DialogFooter>
              <Button variant="outline" type="button" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" disabled={!name.trim() || !email.trim()}>
                <Link2 /> Generate link
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="min-w-0 space-y-4">
            <div className="flex items-center gap-3 rounded-xl border bg-muted/40 p-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
                {name
                  .trim()
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((part) => part[0])
                  .join('')
                  .toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{name.trim()}</p>
                <p className="break-all text-xs text-muted-foreground">{email.trim()}</p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  fail('');
                  setLink(undefined);
                }}
              >
                Edit
              </Button>
            </div>
            <div className="space-y-2">
              <label htmlFor="registration-link" className="text-xs font-medium">
                Registration link
              </label>
              <Input
                ref={field}
                id="registration-link"
                readOnly
                value={link.href}
                onFocus={(e) => e.currentTarget.select()}
              />
              <p className="text-xs text-muted-foreground">
                This link includes the name and email above. Share it only with this person.
              </p>
            </div>
            {local && (
              <p
                role="status"
                className="rounded-lg bg-amber-500/10 p-3 text-xs leading-5 text-amber-800 dark:text-amber-200"
              >
                This link works only on this computer. For another device, generate it from the deployed
                CRM.
              </p>
            )}
            <div className="grid gap-2 sm:grid-cols-[auto_1fr]">
              <Button variant="outline" onClick={copy} aria-live="polite">
                {copied ? (
                  <>
                    <Check /> Copied
                  </>
                ) : (
                  <>
                    <Copy /> Copy link
                  </>
                )}
              </Button>
              <Button
                onClick={() =>
                  window.open(gmailDraft(name, email, link.href), '_blank', 'noopener,noreferrer')
                }
              >
                <Mail /> Compose in Gmail <ExternalLink />
              </Button>
            </div>
            <DialogFooter>
              {direct && (
                <Button variant="ghost" disabled={busy} onClick={sendDirectly}>
                  {busy ? 'Sending…' : 'Send via Supabase'}
                </Button>
              )}
              <Button variant="secondary" disabled={busy} onClick={close}>
                Done
              </Button>
            </DialogFooter>
          </div>
        )}
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
