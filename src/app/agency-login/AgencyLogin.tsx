import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AgencyAccountForm } from '@/app/agencies/forms';
import { BrandLogo } from '@/components/layout/BrandLogo';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import type { AgencyEntry } from '@/lib/agencies/onboarding';
import { getAgencySession } from '@/lib/agencies/server';

const content = {
  signin: { title: 'Sign in to NestCRM', detail: 'Use your agency email to open your workspace.' },
  register: { title: 'Register your agency', detail: 'Create and verify your account, then enter your agency name. You’ll be its first administrator.' },
  join: { title: 'Join with an invitation', detail: 'Use the email and invitation code from your agency administrator. If you already have an account, sign in to accept the invitation.' },
};

export async function AgencyLogin({ mode }: { mode: AgencyEntry }) {
  const session = await getAgencySession();
  if (session.status === 'signed-in') redirect(mode === 'signin' ? '/agencies' : `/agencies?mode=${mode}`);
  const { title, detail } = content[mode];

  return (
    <main className="grid min-h-screen lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <aside className="flex flex-col justify-between gap-8 bg-[#091a2b] px-6 py-8 text-slate-100 sm:px-10 lg:px-14 lg:py-14">
        <BrandLogo size={40} lightText />
        <div className="hidden space-y-3 lg:block">
          <p className="text-3xl font-semibold">Your agency’s workspace</p>
          <p className="max-w-sm text-sm leading-6 text-slate-300">Manage leads, properties, bookings, and your team in one place.</p>
        </div>
      </aside>
      <section className="flex flex-col px-6 py-6 sm:px-10 lg:px-14">
        <div className="self-end"><ThemeToggle /></div>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 py-10">
          <header className="space-y-2">
            <h1 className="text-2xl font-semibold">{title}</h1>
            <p className="text-sm leading-6 text-muted-foreground">{detail}</p>
          </header>
          {session.status === 'unavailable'
            ? <p role="alert" className="text-sm text-destructive">Sign-in is temporarily unavailable.</p>
            : <AgencyAccountForm mode={mode} />}
          <nav aria-label="Account options" className="flex flex-wrap gap-x-5 gap-y-2 border-t pt-4 text-sm font-medium text-primary">
            {mode !== 'signin' && <Link href="/login" className="hover:underline">Back to sign in</Link>}
            {mode === 'signin' && <Link href="/register-agency" className="hover:underline">Register an agency</Link>}
            {mode === 'signin' && <Link href="/join-agency" className="hover:underline">Join with an invitation</Link>}
          </nav>
        </div>
      </section>
    </main>
  );
}
