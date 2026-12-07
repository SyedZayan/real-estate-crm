'use client';

import { AgencyForm, AgencySubmit } from '@/app/agencies/AgencyForm';
import { Input } from '@/components/ui/input';
import type { AgencyProperty } from '@/lib/agencies/property-workspace';
import { addBuyer, bookProperty, cancelBooking, removeProperty, saveProperty } from './actions';

const fieldClass = 'block space-y-1 text-sm font-medium';
const selectClass = 'block w-full rounded-md border border-input bg-background px-3 py-2 text-sm';

export function PropertyEditor({ slug, property }: { slug: string; property?: AgencyProperty }) {
  return (
    <AgencyForm key={property?.version} action={saveProperty.bind(null, { slug, propertyId: property?.id, version: property?.version })}>
      {(pending) => <>
        <label className={fieldClass}><span>Property name or unit number</span><Input name="name" required maxLength={120} defaultValue={property?.name} /></label>
        <label className={fieldClass}><span>Address</span><Input name="address" required maxLength={300} defaultValue={property?.address} /></label>
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <label className={fieldClass}><span>Asking price</span><Input name="price" required type="number" min="0.01" max="999999999999.99" step="0.01" defaultValue={property?.asking_price} /></label>
          <label className={fieldClass}><span>Currency</span><select name="currency" className={selectClass} defaultValue={property?.currency ?? 'PKR'}>
            {['PKR', 'USD', 'AED', 'GBP', 'EUR'].map((currency) => <option key={currency}>{currency}</option>)}
          </select></label>
        </div>
        <label className={fieldClass}><span>Details <span className="font-normal text-muted-foreground">(optional)</span></span>
          <textarea name="details" maxLength={4000} className={selectClass} rows={4} defaultValue={property?.details} />
        </label>
        <AgencySubmit pending={pending}>{property ? 'Save changes' : 'Add property'}</AgencySubmit>
      </>}
    </AgencyForm>
  );
}

export function BuyerAndBookingForms({ slug, property, buyers, preferredBuyerId }: {
  slug: string; property: AgencyProperty; buyers: { id: string; name: string; phone: string }[]; preferredBuyerId?: string;
}) {
  const context = { slug, propertyId: property.id };
  return (
    <div className="space-y-4">
      {buyers.length > 0 && (
        <AgencyForm action={bookProperty.bind(null, { ...context, version: property.version })}>
          {(pending) => <>
            <label className={fieldClass}><span>Buyer</span><select name="lead" className={selectClass} required defaultValue={preferredBuyerId ?? ''}>
              <option value="" disabled>Select a buyer</option>
              {buyers.map((buyer) => <option key={buyer.id} value={buyer.id}>{buyer.name} · {buyer.phone}</option>)}
            </select></label>
            <label className={fieldClass}><span>Deposit ({property.currency})</span><Input name="deposit" required type="number" min="0" max={property.asking_price} step="0.01" defaultValue="0" /></label>
            <AgencySubmit pending={pending}>Confirm booking</AgencySubmit>
          </>}
        </AgencyForm>
      )}
      <details className="space-y-3 rounded-md border p-3" open={buyers.length === 0 || undefined}>
        <summary className="cursor-pointer text-sm font-medium">Add a buyer</summary>
        <AgencyForm action={addBuyer.bind(null, context)}>
          {(pending) => <>
            <label className={fieldClass}><span>Name</span><Input name="name" required maxLength={120} /></label>
            <label className={fieldClass}><span>Phone</span><Input name="phone" required type="tel" maxLength={40} /></label>
            <AgencySubmit pending={pending}>Add buyer</AgencySubmit>
          </>}
        </AgencyForm>
      </details>
    </div>
  );
}

export function PropertyRemoval({ slug, propertyId }: { slug: string; propertyId: string }) {
  return <AgencyForm action={removeProperty.bind(null, { slug, propertyId })}>
    {(pending) => <>
      <label className="flex items-center gap-2 text-sm"><input name="confirm" type="checkbox" required /> Remove this property from the list</label>
      <AgencySubmit pending={pending}>Remove property</AgencySubmit>
    </>}
  </AgencyForm>;
}

export function BookingCancellation({ slug, propertyId, bookingId }: { slug: string; propertyId: string; bookingId: string }) {
  return <AgencyForm action={cancelBooking.bind(null, { slug, propertyId, bookingId })}>
    {(pending) => <>
      <label className="flex items-center gap-2 text-sm"><input name="confirm" type="checkbox" required /> Make this property available again</label>
      <AgencySubmit pending={pending}>Cancel booking</AgencySubmit>
    </>}
  </AgencyForm>;
}
