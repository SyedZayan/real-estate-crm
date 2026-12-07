import Link from 'next/link';
import { Building, ShieldCheck, User } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

export interface BookingEntry {
  id: string; reference: string; date: string; status: 'Confirmed' | 'Cancelled';
  lead?: { href: string; name: string; phone: string };
  property: string; propertyHref?: string; type?: string; location?: string;
  price: string; deposit: string; agent: string;
}

export function CrmBookingsTable({ bookings }: { bookings: BookingEntry[] }) {
  return (
        <div className="rounded-lg border border-border bg-card shadow-2xs overflow-x-auto">
          {bookings.length === 0 ? (
            <div className="p-8 sm:p-12 text-center space-y-3 min-w-[280px]">
              <ShieldCheck className="h-10 w-10 text-muted-foreground/60 mx-auto" />
              <p className="text-sm text-foreground font-semibold">
                No units booked yet.
              </p>
              <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                Pick an available unit from the inventory tab to make a booking.
              </p>
            </div>
          ) : (
            <div className="min-w-[760px]">
            <Table>
              <TableHeader className="bg-muted/40">
                <TableRow>
                  <TableHead className="font-semibold text-foreground text-xs">Booking ID</TableHead>
                  <TableHead className="font-semibold text-foreground text-xs">Customer / Lead</TableHead>
                  <TableHead className="font-semibold text-foreground text-xs">Property Unit</TableHead>
                  <TableHead className="font-semibold text-foreground text-xs">Price</TableHead>
                  <TableHead className="font-semibold text-foreground text-xs">Token Paid</TableHead>
                  <TableHead className="font-semibold text-foreground text-xs">Closing Agent</TableHead>
                  <TableHead className="font-semibold text-foreground text-xs">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {bookings.map((booking) => (
                  <TableRow key={booking.id} className="hover:bg-muted/30">
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      <span className="font-semibold text-foreground">
                        {booking.reference}
                      </span>
                      <span className="text-[10px] block">
                        {booking.date}
                      </span>
                    </TableCell>

                    <TableCell>
                      {booking.lead ? (
                        <Link
                          href={booking.lead.href}
                          className="font-semibold text-foreground hover:text-primary text-xs block"
                        >
                          {booking.lead.name}
                          <span className="text-[11px] text-muted-foreground font-normal block">
                            {booking.lead.phone}
                          </span>
                        </Link>
                      ) : (
                        <span className="text-xs text-muted-foreground">Prospect</span>
                      )}
                    </TableCell>

                    <TableCell>
                      <div className="flex items-center gap-1.5 text-xs">
                        <Building className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <div>
                          <span className="font-bold text-foreground">
                            {booking.propertyHref ? <Link href={booking.propertyHref} className="hover:text-primary">{booking.property}</Link> : booking.property}
                          </span>{' '}
                          <span className="text-muted-foreground">
                            {booking.type ? '(' + booking.type + ')' : ''}
                          </span>
                          <span className="text-[11px] text-muted-foreground block truncate max-w-[150px]">
                            {booking.location}
                          </span>
                        </div>
                      </div>
                    </TableCell>

                    <TableCell className="text-xs font-semibold text-foreground">
                      {booking.price}
                    </TableCell>

                    <TableCell className="text-xs font-bold text-emerald-700">
                      {booking.deposit}
                    </TableCell>

                    <TableCell className="text-xs text-muted-foreground">
                      <div className="flex items-center gap-1">
                        <User className="h-3 w-3 text-muted-foreground" />
                        <span>
                          {booking.agent}
                        </span>
                      </div>
                    </TableCell>

                    <TableCell>
                      <Badge
                        variant="outline"
                        className={booking.status === 'Cancelled' ? 'text-[10px] font-bold uppercase text-muted-foreground' : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800 text-[10px] font-bold uppercase'}
                      >
                        {booking.status}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </div>
          )}
        </div>
  );
}
