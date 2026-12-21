# NestCRM property map

Open **Property Inventory → Map view**. The list and markers come from the same authorized inventory query. Only units with published coordinates appear here. Inventory and bookings keep using the original unit records.

## Setup

Set the following public build variables in the deployment and in local `.env.local`, then restart Next.js or rebuild.

```dotenv
NEXT_PUBLIC_MAPBOX_TOKEN=
```

The existing client also accepts `
The [database installer](server/src/schema.ts) applies the [map schema](server/migrations/004_unit_map.sql). Directors manage project access and individual listing assignments in Team Management. A representative needs both to see the unit.

## Publishing a unit

Select **Set map location after adding this unit** in Add Unit, or use the map icon on an existing unit. Saving inventory and publishing to the map are separate operations. Verify the address, adjust the pin, confirm currency, sale or rent, room counts and optional HTTPS photo links. Removing a listing deletes its map metadata only. Existing project imagery is used when available. The numeric unit price is shared with inventory. Currency describes this amount on the map, with no conversion. Existing CRM screens still use their original dollar formatting. Use the currency filter before comparing different currencies.

## Checks

Run `npm run build`, `npx tsc --noEmit` and `npx eslint src/app/properties/page.tsx src/components/properties/map scripts/test-unit-map.mjs`. For an isolated database test on PowerShell with Node 24:

```powershell
npm --prefix server ci
node scripts/test-unit-map.mjs
```

Verify real tiles, attribution, autocomplete, pin persistence and synchronized search using a staging project with authorized director, read-only and unassigned accounts. Search uses batches of 500 rows and renders 40 list cards per page. The RPC accepts optional center_lng, center_lat and radius_km for distance queries. Polygon boundaries use longitude/latitude pairs and should not cross the antimeridian.
