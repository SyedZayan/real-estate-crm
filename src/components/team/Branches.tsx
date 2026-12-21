'use client';
import { useEffect, useState } from 'react';
import { Building2, Plus } from 'lucide-react';
import { apiRequest } from '@/lib/api/client';
import { crmService } from '@/lib/crm-service';
import { Button } from '@/components/ui/button';
import OfficeLink from './OfficeLink';
import WorkspaceForm from './WorkspaceForm';
type Directory = {
  current: string;
  items: {
    plan: string;
    office_limit: number;
    company: string;
    branch: string;
    code: string;
    headquarters: string;
  }[];
};
export default function Branches() {
  const [data, setData] = useState<Directory>();
  const [adding, add] = useState(false);
  const [error, fail] = useState(false);
  const [created, createdCode] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    apiRequest<Directory>('/branches', { signal: controller.signal })
      .then(setData)
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [created]);
  const active = data?.items.find((b) => b.code === data.current);
  if (error) return <p role="alert">Branch directory unavailable.</p>;
  if (!active || !data) return null;
  return (
    <section className="rounded-2xl border bg-card p-5 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Building2 className="size-10 rounded-xl bg-primary p-2 text-primary-foreground" />
        <div className="mr-auto min-w-0 break-words">
          <h2 className="font-semibold">
            {active.company} · {active.branch}
          </h2>
          <p className="text-xs text-muted-foreground">
            Workspace {active.code} ·{' '}
            {active.headquarters === active.code
              ? active.plan + ' · ' + data.items.length + ' of ' + active.office_limit + ' offices'
              : 'Branch office'}
          </p>
        </div>
        {active.headquarters === active.code && (
          <Button
            variant="outline"
            disabled={data.items.length >= active.office_limit}
            onClick={() => add(!adding)}
            aria-expanded={adding}
          >
            <Plus />
            {adding ? 'Cancel' : 'Add branch'}
          </Button>
        )}
      </div>
      <OfficeLink code={active.code} />
      {adding && (
        <div className="max-w-xl space-y-4 border-t pt-4">
          <p className="text-sm text-muted-foreground">
            Set up a separate director login for this branch. Its staff, files and records stay
            inside the branch.
          </p>
          <WorkspaceForm
            onCreate={(code) => {
              createdCode(code);
              add(false);
            }}
          />
        </div>
      )}
      {created && (
        <div role="status" className="space-y-2 text-sm">
          Branch created. Send this link to the branch director so they can set their password.
          <OfficeLink key={created} code={created} setup />
        </div>
      )}
      {data.items.length > 1 && (
        <div className="divide-y">
          {data.items
            .filter((b) => b.code !== data.current)
            .map((b) => (
              <div
                key={b.code}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
              >
                <span className="break-all">
                  {b.branch} · {b.code}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={async () => {
                    await crmService.logout();
                    location.assign('/login?w=' + b.code);
                  }}
                >
                  Sign out and switch
                </Button>
              </div>
            ))}
        </div>
      )}
    </section>
  );
}
