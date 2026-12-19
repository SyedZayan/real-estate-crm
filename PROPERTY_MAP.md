# NestCRM property map

Open **Property Inventory → Map view**. The list and markers come from the same Supabase query. Only units with published coordinates appear here. Inventory and bookings keep using the original unit records.

## Setup

Set the following public build variables in the deployment and in local `.env.local`, then restart Next.js or rebuild.

```dotenv
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
NEXT_PUBLIC_MAPBOX_TOKEN=
```

The existing client also accepts `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in place of the anonymous key. Never place a service role key or a Mapbox secret in public variables. Use a public Mapbox token beginning with `pk.` restricted to the CRM origins including the local origin for development. Enable styles, fonts, tiles and Geocoding v6. Confirm the account is eligible for [permanent geocoding](https://docs.mapbox.com/api/search/geocoding/). Autocomplete and exploration are temporary. Selecting an editor suggestion makes a separate billable permanent request by Mapbox ID. Only that response populates the saved fields. Users can also enter their own verified coordinates.

Apply [004_unit_map.sql](supabase/migrations/004_unit_map.sql) after the core schema on PostgreSQL 15+ using the Supabase SQL editor or migration workflow. No existing locations are inferred. Each live user needs a Supabase Auth account, a matching profile and explicit project access. Grant access from an administrator SQL session using real UUIDs.

```sql
insert into public.map_project_access(user_id, project_id, can_edit)
values ('<auth-user-uuid>', '<project-uuid>', false)
on conflict(user_id,project_id) do update set can_edit=excluded.can_edit;
```

Grant only projects belonging to the user's organization. Set `can_edit` true only for trusted directors. Database policies also require the admin profile role for writes. Delete the access row to revoke a grant. Recheck grants when transferring a project or moving units. No user can self-provision map access through the client.

This branch has no organization membership table. Map permissions are explicit per project. The rest of the CRM still has shared inventory and demo policies, including anonymous access in migrations 002 and 003. Review and replace those policies and the demo authentication paths before a multi-tenant rollout. The map migration does not secure unrelated CRM endpoints.

## Publishing a unit

Select **Set map location after adding this unit** in Add Unit, or use the map icon on an existing unit. Saving inventory and publishing to the map are separate operations. Verify the address, adjust the pin, confirm currency, sale or rent, room counts and optional HTTPS photo links. Removing a listing deletes its map metadata only. Existing project imagery is used when available. The numeric unit price is shared with inventory. Currency describes this amount on the map, with no conversion. Existing CRM screens still use their original dollar formatting. Use the currency filter before comparing different currencies.

## Checks

Run `npm run build`, `npx tsc --noEmit` and `npx eslint src/app/properties/page.tsx src/components/properties/map scripts/test-unit-map.mjs`. For an isolated database test on PowerShell with Node 24:

```powershell
npm install --prefix "$env:TEMP/nest-map-tools" @electric-sql/pglite
$env:NODE_PATH="$env:TEMP/nest-map-tools/node_modules"
node scripts/test-unit-map.mjs
```

Verify real tiles, attribution, autocomplete, pin persistence and synchronized search using a staging project with authorized director, read-only and unassigned accounts. Search uses batches of 500 rows and renders 40 list cards per page. Keep the Supabase API row limit at 500 or above. The RPC accepts optional center_lng, center_lat and radius_km for distance queries. Polygon boundaries use longitude/latitude pairs and should not cross the antimeridian.
