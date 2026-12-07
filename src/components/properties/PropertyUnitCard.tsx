import type { ReactNode } from 'react';
import { CheckCircle, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';

export function PropertyUnitCard({ name, location, floor, type, area, price, booked, action }: {
  name: string; location: string; floor?: number; type?: string; area?: number; price: string; booked: boolean; action: ReactNode;
}) {
  return <Card className={`relative overflow-hidden border bg-card transition-all duration-150 ${booked
    ? 'border-border/60 bg-muted/20 opacity-80' : 'border-border hover:border-primary/50 hover:shadow-2xs'}`}>
    <CardContent className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <h4 className="break-words text-sm font-bold text-foreground">{name}</h4>
            {floor !== undefined && <span className="text-[11px] text-muted-foreground">• Flr {floor}</span>}
          </div>
          <p className="truncate text-[11px] text-muted-foreground" title={location}>{location}</p>
        </div>
        <Badge variant={booked ? 'secondary' : 'outline'} className={`px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${booked
          ? 'bg-muted text-muted-foreground' : 'border-emerald-300 bg-emerald-50/60 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300'}`}>
          {booked ? <><XCircle className="size-3" /> Booked</> : <><CheckCircle className="size-3 text-emerald-600" /> Available</>}
        </Badge>
      </div>
      {(type || area !== undefined) && <div className="grid grid-cols-2 gap-2 rounded-md border border-border/50 bg-muted/40 px-2.5 py-2 text-xs">
        {type && <div><span className="block text-[10px] font-medium uppercase text-muted-foreground">Type</span><span className="font-semibold">{type}</span></div>}
        {area !== undefined && <div><span className="block text-[10px] font-medium uppercase text-muted-foreground">Area</span><span className="font-semibold">{area} sqft</span></div>}
      </div>}
      <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2">
        <div><span className="block text-[9px] font-semibold uppercase text-muted-foreground">Price</span><span className="text-sm font-bold">{price}</span></div>
        {action}
      </div>
    </CardContent>
  </Card>;
}
