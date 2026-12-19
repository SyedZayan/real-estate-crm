import { useState } from 'react';
import { SlidersHorizontal, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AddressSearch, type Place } from './AddressSearch';
import type { Filters } from './data';
const choices = {
  purpose: ['Sale', 'Rent'],
  status: ['Available', 'Booked'],
  type: ['Studio', '1BHK', '2BHK', '3BHK', '4BHK', 'Penthouse', 'Villa'],
};
const numbers = {
  min: 'Min price',
  max: 'Max price',
  beds: 'Min beds',
  baths: 'Min baths',
  area: 'Min ft²',
  maxArea: 'Max ft²',
};
export function FilterBar({
  apply,
  pick,
  reset,
}: {
  apply: (values: Filters) => void;
  pick: (p: Place) => void;
  reset: () => void;
}) {
  const [expanded, toggle] = useState(false);
  const [error, setError] = useState('');
  const [count, setCount] = useState(0);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const values: Filters = {};
        for (const [k, v] of new FormData(e.currentTarget)) if (v) values[k] = String(v);
        if (+values.min > +values.max || +values.area > +values.maxArea) {
          setError('Minimum must not exceed maximum.');
          return;
        }
        if (values.currency) values.currency = values.currency.toUpperCase();
        setError('');
        setCount(Object.keys(values).length);
        apply(values);
        toggle(false);
      }}
    >
      <div className="flex items-center gap-2">
        <AddressSearch onPick={pick} />
        <Button
          variant="outline"
          type="button"
          aria-expanded={expanded}
          onClick={() => toggle(!expanded)}
        >
          <SlidersHorizontal />
          Filters {count || ''}
        </Button>
        <Button type="button" variant="ghost" aria-label="Reset search and filters" onClick={reset}>
          <RotateCcw />
          <span className="hidden sm:inline">Reset</span>
        </Button>
      </div>
      <div hidden={!expanded}>
        <div className="mt-3 grid grid-cols-2 items-end gap-2 text-xs sm:grid-cols-4 xl:grid-cols-6 [&_input]:mt-1 [&_input]:w-full [&_input]:rounded-md [&_input]:border [&_input]:p-2">
          {Object.entries(choices).map(([k, options]) => (
            <label key={k} className="capitalize">
              {k}
              <select name={k} className="mt-1 block w-full rounded-md border bg-background p-2">
                <option value="">Any</option>
                {options.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          ))}
          <label>
            Currency
            <input name="currency" placeholder="Any" pattern="[a-zA-Z]{3}" maxLength={3} />
          </label>
          {Object.entries(numbers).map(([k, v]) => (
            <label key={k}>
              {v}
              <input
                name={k}
                type="number"
                min={0}
                max={k === 'beds' || k === 'baths' ? 100 : 1e14}
                step={k === 'beds' || k === 'baths' ? 1 : 0.01}
              />
            </label>
          ))}
          <Button type="submit">Apply filters</Button>
          {error && <span role="alert">{error}</span>}
        </div>
      </div>
    </form>
  );
}
