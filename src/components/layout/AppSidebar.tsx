'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import {
  FileCheck2,
  ChartNoAxesCombined,
  CalendarClock,
  CalendarDays,
  Wallet,
  Building2,
  Users,
  LayoutDashboard,
  CheckCircle2,
  Shield,
  UserCheck,
  ChevronsUpDown,
  User,
  X,
  LogOut,
} from 'lucide-react';
import { canVisit } from '@/lib/permissions';
import { crmService } from '@/lib/crm-service';

import { Profile } from '@/lib/types/crm';
import { BrandLogo } from './BrandLogo';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from 'sonner';

interface AppSidebarProps {
  open?: boolean;
  onClose?: () => void;
}

export function AppSidebar({ open = false, onClose }: AppSidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<Profile | null>(null);

  useEffect(() => {
    void Promise.resolve().then(() => {
      setCurrentUser(crmService.getCurrentUser());
    });

    const handleUserChange = () => {
      setCurrentUser(crmService.getCurrentUser());
    };
    window.addEventListener('crm-user-changed', handleUserChange);
    return () => window.removeEventListener('crm-user-changed', handleUserChange);
  }, []);

  const handleLogout = async () => {
    await crmService.logout();
    toast.info('Signed out of workspace.');
    router.replace('/login');
  };

  const sections = [
    {
      title: 'Daily work',
      items: [
        { href: '/', label: 'Overview', icon: LayoutDashboard },
        { href: '/leads', label: 'Leads & Pipeline', icon: Users },
        { href: '/follow-ups', label: 'Follow-ups', icon: CalendarClock },
        { href: '/visits', label: 'Site Visits', icon: CalendarDays },
      ],
    },
    {
      title: 'Property sales',
      items: [
        { href: '/properties', label: 'Inventory & Units', icon: Building2 },
        { href: '/bookings', label: 'Bookings', icon: CheckCircle2 },
        { href: '/payments', label: 'Payments', icon: Wallet },
        { href: '/documents', label: 'Documents', icon: FileCheck2 },
        { href: '/reports', label: 'Reports', icon: ChartNoAxesCombined },
      ],
    },
    {
      title: 'Settings',
      items: [
        ...(currentUser?.role === 'admin'
          ? [
              { href: '/team', label: 'Team Management', icon: UserCheck },
              { href: '/company', label: 'Company & billing', icon: Building2 },
            ]
          : []),
        { href: '/profile', label: 'Profile & security', icon: User },
      ],
    },
  ];

  return (
    <aside
      className={`
        bg-background flex-col shrink-0 select-none border-r border-border/60
        lg:w-64 xl:w-72 h-dvh lg:sticky top-0
        ${
          open
            ? 'flex fixed inset-y-0 left-0 z-50 w-[85vw] max-w-72 shadow-2xl animate-in slide-in-from-left duration-200'
            : 'hidden'
        } lg:flex
      `}
    >
      {/* Workspace / Brand Header */}
      <div className="h-16 sm:h-20 flex items-center justify-between px-4 sm:px-5 shrink-0 border-b border-border/60">
        <BrandLogo size={36} tagline="Close more. Manage less." />
        {/* Mobile close button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close menu"
          className="lg:hidden flex h-9 w-9 items-center justify-center rounded-full hover:bg-muted text-muted-foreground hover:text-foreground transition cursor-pointer shrink-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav aria-label="Main menu" className="min-h-0 flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {sections.map(({ title, items }) => (
          <section key={title} aria-label={title}>
            <h2 className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {title}
            </h2>
            {items
              .filter((item) => canVisit(item.href))
              .map(({ href, label, icon: Icon }) => {
                const selected = pathname === href || pathname.startsWith(href + '/');
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={selected ? 'page' : undefined}
                    prefetch={
                      ['/visits', '/payments', '/documents', '/reports'].includes(href)
                        ? false
                        : null
                    }
                    onClick={onClose}
                    className={
                      'flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors ' +
                      (selected
                        ? 'bg-primary text-primary-foreground shadow-xs'
                        : 'text-foreground/80 hover:bg-muted hover:text-foreground')
                    }
                  >
                    <Icon
                      className={
                        'size-4 shrink-0 ' + (selected ? 'text-primary-foreground' : 'text-primary')
                      }
                    />
                    {label}
                  </Link>
                );
              })}
          </section>
        ))}
      </nav>

      {/* Account menu */}
      {currentUser && (
        <div className="p-4 border-t border-border/60 bg-background">
          <div className="flex items-center justify-between p-2 rounded-3xl border border-border/70 bg-card hover:border-foreground/20 transition-colors">
            {/* Direct Link to Profile */}
            <Link
              href="/profile"
              className="flex items-center gap-2.5 min-w-0 flex-1 p-1 rounded-2xl hover:bg-muted transition text-left cursor-pointer group"
              title="Click to view and edit profile"
            >
              <div className="relative shrink-0">
                {currentUser.avatar_url ? (
                  <Image
                    unoptimized
                    width={32}
                    height={32}
                    src={currentUser.avatar_url}
                    alt={currentUser.full_name}
                    className="h-8 w-8 rounded-full object-cover border border-border group-hover:ring-2 group-hover:ring-foreground/20 transition"
                  />
                ) : (
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-foreground font-bold text-xs border border-border transition">
                    {currentUser.role === 'admin' ? (
                      <Shield className="h-4 w-4 text-foreground" />
                    ) : (
                      <UserCheck className="h-4 w-4 text-foreground" />
                    )}
                  </div>
                )}
                <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-background" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-foreground truncate transition-colors">
                  {currentUser.full_name}
                </div>
                <div className="text-[10px] text-muted-foreground truncate">
                  {currentUser.email}
                </div>
              </div>
            </Link>

            {/* User Action Menu */}
            <DropdownMenu>
              <DropdownMenuTrigger
                className="p-1.5 rounded-full hover:bg-muted text-muted-foreground hover:text-foreground transition cursor-pointer shrink-0"
                title="Account options"
              >
                <ChevronsUpDown className="h-4 w-4" />
                <span className="sr-only">Toggle user menu</span>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="end" className="w-56 mb-2">
                <DropdownMenuLabel className="text-xs text-muted-foreground font-semibold uppercase tracking-wider px-2 py-1">
                  My Account
                </DropdownMenuLabel>
                <Link href="/profile">
                  <DropdownMenuItem className="cursor-pointer text-xs font-medium py-2">
                    <User className="h-3.5 w-3.5 mr-2 text-foreground" />
                    View & Edit Profile
                  </DropdownMenuItem>
                </Link>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={handleLogout}
                  className="cursor-pointer text-xs font-medium py-2 text-destructive focus:text-destructive"
                >
                  <LogOut className="h-3.5 w-3.5 mr-2" />
                  Sign Out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      )}
    </aside>
  );
}
