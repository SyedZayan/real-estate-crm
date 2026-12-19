# NestCRM

Next.js 16 frontend, Fastify 5 API and PostgreSQL. This branch uses a separate Node server. The hosted Supabase implementation is preserved on [version2.0](https://github.com/SyedZayan/real-estate-crm/tree/version2.0).

See the [database and backend guide](BACKEND.md) for the data model, permission boundaries and API.

## Local setup

Use Node.js 22 or 24, npm and a dedicated PostgreSQL 15+ database. Run npm ci at the repository root and again in server. Keep both lockfiles.

1. Copy [server/.env.example](server/.env.example) to server/.env. Set DATABASE_URL to the direct connection string for an empty database. Use verified TLS for remote connections. Generate a fresh JWT_SECRET with at least 32 random bytes. Set GROQ_API_KEY only on the server if NestAI is enabled.
2. Set NEXT_PUBLIC_API_URL in the root .env.local to http://localhost:4000/api/v1 for development. Set CORS_ORIGIN in server/.env to http://localhost:3000. Update both when changing hosts. The browser and the Next.js server must both be able to reach the API.
3. From server, run npm run db:init **once**. The installer needs schema creation privileges, role creation or existing roles, and permission to grant membership in authenticated and anon. It creates local auth and storage schemas, installs the business migrations and skips the legacy demo grants. Use a dedicated database and trusted setup credentials. Do not run it against an existing Supabase workspace.
4. For a new workspace only, set DIRECTOR_EMAIL, DIRECTOR_PASSWORD (14+ characters), PROJECT_NAME and PROJECT_LOCATION. Run npm run db:bootstrap in server. Remove the temporary settings afterwards. The command creates the first director with edit access to the first project. It refuses populated workspaces. For a data migration, skip bootstrap and plan the import before allowing sign-ins.
5. Run npm run dev inside server and npm run dev at the root in separate terminals. Check http://localhost:4000/api/v1/health before signing in. Memory repositories are for isolated legacy tests only.
6. Invite staff in Team Management. Send the one-time link to the intended email. After activation, review and grant project access. Self-registered users need a director to generate their link using the same email.

## Validation

- From server, npm test runs the legacy memory suite. npm run test:postgres builds Fastify, initializes disposable PGlite and exercises the current API. AI responses are simulated in this test.
- At the root, npm run build builds the frontend. Run npx eslint src server/src to check application code.
- For the mobile integration check, make Chrome and playwright-core available. Build the frontend with NEXT_PUBLIC_API_URL=http://127.0.0.1:4117/api/v1. From server, run node tests/postgres.cjs with BROWSER_TEST=1 and CORS_ORIGIN=http://127.0.0.1:3198. Use a normal frontend build afterwards for deployment.
- scripts/test-unit-map.mjs checks historical business SQL with PGlite on NODE_PATH. Older Supabase browser fixtures in scripts belong to the version2.0 flow.

## Deployment

Build and start the API and frontend separately with npm run build and npm start. Provide persistent shared storage for server/uploads and back it up alongside PostgreSQL. Use a private network or verified HTTPS, restrict CORS, set NODE_ENV=production and configure request limits at the ingress. Keep the repository SQL directories available for fresh installations. No database changes happen on server start.

Before switching real traffic, rehearse the import on a separate database. Preserve IDs, assignments, reservations, installment balances and activity. Transfer media objects and metadata together. Existing Supabase passwords and sessions are not imported by the installer. Plan account re-enrollment and verify counts, receipts per currency, representative permissions and shared links. Keep the old deployment available until verification is complete.

## License

MIT License. Developed for modern real estate sales teams.
