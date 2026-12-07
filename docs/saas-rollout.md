# NestCRM SaaS rollout

The first release uses one Next.js application, managed PostgreSQL, Supabase Auth, and private object storage. Agency membership is separate from a user's identity. A shared application lets every agency receive new features from the same deployment.

## Phase 1 · Agency foundation

- [x] Add agencies and per-agency roles with row-level policies and no direct client writes.
- [x] Add atomic agency provisioning for a verified Supabase user. The new membership is an administrator of that agency.
- [x] Add `GET /api/agencies` for active memberships and `POST /api/agencies` for provisioning. The POST body takes `name` and `slug`.
- [x] Add PostgreSQL checks for membership isolation, revoked access, duplicate slugs, and rejected provisioning by anonymous or unverified users.
- [x] Add agency account signup and sign-in, agency registration, and workspace selection at `/agencies`.
- [x] Add a membership-gated portal at `/agency/[slug]`. An unavailable agency and an agency outside the caller's membership both return 404 to a signed-in user.
- [x] Let an agency admin issue a seven-day, single-use code for a sales representative. Redemption requires a verified Supabase identity with the invited email. Only the code digest is stored.
- [ ] Add member management, invitation cancellation, and audit history. Codes are shared manually until transactional email delivery is configured.

## Phase 2 · CRM authorization and data migration

- [ ] Inventory legacy records and reconcile agency owners and lead assignments with verified user identities. Establish a migration plan for each source before importing.
- [ ] Add agency ownership and same-agency foreign keys throughout leads, notes, inventory, and bookings.
- [ ] Replace demo policies and the legacy booking RPC. Derive the actor from the verified session and preserve the database booking transaction and unique confirmed booking constraint.
- [ ] Route CRM reads and writes through the verified agency context. Remove file-backed credentials and production browser fallback during cutover.
- [ ] Verify that direct URLs, search, lead reassignment, report totals, and booking concurrency follow the same access rules.

## Phase 3 · Documents and dashboards

- [ ] Add private uploads and authorize downloads against the current lead assignment and agency membership. Record document and role changes for audit.
- [ ] Add company-wide dashboards for admins and assigned-work dashboards for sales representatives.

## Phase 4 · Pilot and release

- [ ] Rehearse migration, backup restoration, and rollback in staging. Pilot with two agencies and verify isolation before opening registration.
- [ ] Add deployment checks, monitoring, and tenant-scoped feature flags. Introduce background work as exports and reminders require it.

## Deployment status

Migrations `004_agency_workspaces.sql` and `005_agency_invitations.sql` add the agency foundation alongside the legacy CRM. Use `/agencies` for the new onboarding flow. Configure Supabase Auth to require email confirmation and send confirmation mail before enabling agency signup. After confirming the email, the user returns to `/agencies` and signs in with the invited account. The existing CRM screens still use their legacy account and data paths. Deploy the full SaaS flow only after legacy access has been removed and the tenant policies have been verified in staging.

The migration chain and both SQL suites under `supabase/tests` passed on disposable PostgreSQL 18 with a minimal Supabase Auth schema and test roles. The production build and signed-out workspace routes passed locally. Staging still needs to verify deployed PostgREST access, confirmation email delivery, and the full invitation flow with real Supabase sessions.
