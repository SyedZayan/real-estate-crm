import { BookmarkCheck, Plus } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';

export function OverviewActions({ onAddLead, booking }: { onAddLead: () => void; booking: { href: string } | { onClick: () => void } }) {
  const bookingAction = 'href' in booking ? { render: <Link href={booking.href} />, nativeButton: false } : booking;
  return <div className="flex shrink-0 flex-wrap items-center gap-2.5 sm:flex-nowrap">
    <Button variant="outline" onClick={onAddLead}
      className="flex h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full px-4 text-sm font-medium shadow-2xs hover:bg-muted sm:flex-none sm:px-5">
      <Plus className="h-4 w-4" /> Add Lead
    </Button>
    <Button {...bookingAction}
      className="flex h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-xs hover:bg-primary/90 sm:flex-none sm:px-5">
      <BookmarkCheck className="h-4 w-4" /> Book Unit
    </Button>
  </div>;
}
