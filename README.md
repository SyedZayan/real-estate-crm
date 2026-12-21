# NestCRM

NestCRM is a real estate CRM for companies that manage listings, buyers and installment sales across one or more offices. A director controls project access and listing assignments. Sales representatives manage their buyers, follow-ups and visits. Customers can review confirmed bookings and selected agreements through a separate portal.

[User journey guide](NestCRM_User_Journey_Guide.docx) | [Case study](NestCRM_Case_Study_Content.docx) | [Backend guide](BACKEND.md) | [Deployment](docs/production.md)

## Run an existing workspace

Start PostgreSQL, then run these commands from the repository root with Node.js 24. Install dependencies on the first checkout or after a lockfile change.

```sh
npm ci
npm --prefix server ci
npm run dev:all
```

On Windows, use `npm.cmd` if PowerShell blocks npm scripts. The launcher starts the frontend and API on available configured ports. It skips ports already in use. Check [application health](http://localhost:3000/api/health) and [API health](http://localhost:4000/api/v1/health) if a stale process is running.

| Entry point | Intended user |
| --- | --- |
| [Register a company](http://localhost:3000/register) | First director of a new company |
| [Team sign-in](http://localhost:3000/login) | Directors and representatives with an office link |
| [Platform console](http://localhost:3000/platform) | Platform owner with separate credentials and an authenticator |
| Customer invitation | A buyer invited from a lead record |

## Configure a fresh installation

Use a dedicated PostgreSQL cluster and an empty directory database. Install both dependency sets as shown above. Keep local configuration files outside version control.

1. Copy [server/.env.example](server/.env.example) to `server/.env`. Set `DATA_MODE=postgres`, `DATABASE_URL`, `PORT=4000` and `CORS_ORIGIN=http://localhost:3000`. Set `DATABASE_SSL=false` only for a trusted local database without TLS.
2. Generate a private `JWT_SECRET` with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Store it in the API environment and retain it securely across restarts.
3. Create `.env.local` at the repository root with `NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1`. Add a restricted public `NEXT_PUBLIC_MAPBOX_TOKEN` for [map features](PROPERTY_MAP.md). Optional NestAI requests use `GROQ_API_KEY` on the server.
4. Run `npm --prefix server run db:init` once. The installer creates schemas, grants and policies. It requires permission to create or use the dedicated non-login roles and grant role membership. Never run initialization on an existing workspace.
5. For local company registration, the database account needs permission to create office databases. Production uses a pool of prepared offices. Follow the [deployment guide](docs/production.md) for the separate provisioning account.
6. Run `npm run dev:all` and register a company. Development verification messages appear in the newest file in `~/.nestcrm/outbox` when email delivery is unconfigured. Save the team sign-in link after registration.

For platform administration, run `npm --prefix server run platform:init -- owner@example.com` once in a private terminal with the intended owner email. Save the generated password and enroll the authenticator key. Review [platform operations](docs/platform-console.md) before enabling registration approvals or billing.

## First sale

1. In **Inventory & Units**, create a property, its building or phase, and a unit. Publish verified coordinates to include the unit on the map.
2. In **Team Management**, generate a personal invitation. After activation, approve the representative, grant project access and assign individual units.
3. Create a lead or import up to 100 rows in **Leads & Pipeline**. For a new lead, the director is the default when no rep qualifies. One eligible rep is selected directly. With two or more, **Auto-assign to sales team** rotates leads among eligible reps.
4. Record a follow-up, arrange a site visit and reserve an available unit. Verify the buyer and currency before confirming.
5. Review the booking in **Payments**, create the installment plan and record receipts. Share only approved agreements through the customer portal.

See [lead operations](docs/lead-operations.md), [finance](docs/finance.md), [documents and reports](docs/documents-and-analytics.md) and [portal access](docs/permissions-and-portal.md).

## Architecture

| Component | Responsibility |
| --- | --- |
| [Next.js frontend](src/app) | Staff workspace, public listings, customer portal and owner console |
| [Fastify API](server/src/app.ts) | Authentication, office routing, permissions, files and CRM operations under `/api/v1` |
| [PostgreSQL installer](server/src/schema.ts) | Applies [core migrations](server/migrations) and [application SQL](server/sql) in order. Directory-only tables stay in the directory database. |
| File storage | Keep `server/uploads` persistent and back it up with the databases. |

Visible staff tabs check permissions and office changes every ten seconds. The owner and customer overviews refresh every minute. The API checks authorization on each operation. See [background updates](docs/platform-console.md#background-updates) for the limits of process-local change tracking.

## Verify a change

```sh
npm run build
node scripts/test-lead-csv.mjs
node scripts/test-unit-map.mjs
npm --prefix server run test:company
npm --prefix server run test:postgres
npm --prefix server run test:production
```

Leave `NEST_FLOW_DATABASE` unset for the in-memory company test. The PostgreSQL integration suite uses disposable PGlite databases. It covers office boundaries, reservations, ledger entries and access revocation. Live email, map provider behavior and production capacity require separate staging checks.

## Release

Run `npm run release:pack` to build the deployment archive and SHA-256 file. Follow [single-server deployment](docs/production.md) for HTTPS, database provisioning, service configuration and recovery. Test a backup restore before switching traffic. Starting the API does not upgrade an existing database.
