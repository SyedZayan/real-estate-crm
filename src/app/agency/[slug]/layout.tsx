import Link from 'next/link';
import type { ReactNode } from 'react';
import { AgencySignOutForm } from '@/app/agencies/forms';
import { BrandLogo } from '@/components/layout/BrandLogo';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { agencyWorkspace } from '@/lib/agencies/server';
import { AgencyNavigation } from './AgencyNavigation';

export default async function AgencyLayout({ children, params }: {
  children: ReactNode; params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { agencyName, isAdmin } = await agencyWorkspace(slug);

  return <div className="min-h-screen lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]">
    <aside className="border-b bg-sidebar text-sidebar-foreground lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:border-b-0 lg:border-r">
      <div className="flex items-center justify-between gap-3 px-4 py-4 lg:px-5 lg:py-6">
        <BrandLogo size={34} />
        <div className="lg:hidden"><ThemeToggle /></div>
      </div>
      <AgencyNavigation slug={slug} isAdmin={isAdmin} />
    </aside>
    <div className="min-w-0">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-card px-5 py-3 lg:px-8">
        <div className="min-w-0">
          <p className="truncate font-semibold">{agencyName}</p>
          <p className="text-xs text-muted-foreground">{isAdmin ? 'Administrator' : 'Sales representative'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/agencies?choose=1" className="text-sm text-primary hover:underline">Switch agency</Link>
          <span className="hidden lg:inline-flex"><ThemeToggle /></span>
          <AgencySignOutForm />
        </div>
      </header>
      {children}
    </div>
  </div>;
}
