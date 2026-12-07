# NestCRM SaaS rollout

The first release uses one Next.js application, managed PostgreSQL, Supabase Auth, and private object storage. Agency membership is separate from a user's identity. A shared application lets every agency receive new features from the same deployment.

## Phase 1 · Agency foundation

- [x] Add agencies and per-agency roles with row-level policies and no direct client writes.
- [x] Add atomic agency provisioning for a verified Supabase user. The new membership is an administrator of that agency.
- [x] Add `GET /api/agencies` for active memberships and `POST /api/agencies` for provisioning. The POST body takes `name` and `slug`.
- [x] Add PostgreSQL checks for membership isolation, revoked access, duplicate slugs, and rejected provisioning by anonymous or unverified users.
- [x] Use the original CRM login and registration screen. Owners register an agency, and staff sign up using its agency code. Sign-in opens the existing CRM dashboard for users with one agency.
- [x] Add a membership-gated portal at `/agency/[slug]`. An unavailable agency and an agency outside the caller's membership both return 404 to a signed-in user.
- [x] Generate a unique reusable agency code when the owner registers. Verified staff use the code to request access. Admin approval creates the salesperson membership.
- [x] Add agency codes and join-request approval to Team. Admins can also view members and remove or restore salesperson access. Lead assignment stays in each lead's details.
- [ ] Add agency code rotation and a review history screen. Review decisions are recorded in PostgreSQL.

## Phase 2 · CRM authorization and data migration

- [x] Add agency-owned properties, assigned buyers, and bookings with same-agency foreign keys. Start with one listing per bookable property or unit.
- [x] Build property search, add and edit, removal from active inventory, buyer selection, booking, and booking cancellation in the agency portal.
- [x] Keep booking history after cancellation or property removal. Enforce one active booking per property and prevent removing a property with an active booking.
- [x] Add lead search, stage filters, assignment, notes, and dated follow-ups. An active booking moves a lead to Booked. Cancelling the last active booking restores the previous stage.
- [x] Verify in PostgreSQL that a salesperson assigned one of ten leads can read only that lead, and that reassignment transfers access to its notes and follow-ups.
- [ ] Inventory legacy records and reconcile agency owners and lead assignments with verified user identities. Establish a migration plan for each source before importing.
- [ ] Add agency ownership and same-agency foreign keys throughout leads, notes, inventory, and bookings.
- [ ] Replace demo policies and the legacy booking RPC. Derive the actor from the verified session and preserve the database booking transaction and unique confirmed booking constraint.
- [ ] Route CRM reads and writes through the verified agency context. Remove file-backed credentials and production browser fallback during cutover.
- [ ] Verify that direct URLs, search, lead reassignment, report totals, and booking concurrency follow the same access rules.

## Phase 3 · Documents and dashboards

- [x] Add private property photos and videos with agency permissions and short-lived viewing links. The first release uses direct uploads up to 25 MB per file.
- [ ] Add resumable video uploads, media organization, and retention and cleanup rules.
- [ ] Add private uploads and authorize downloads against the current lead assignment and agency membership. Record document and role changes for audit.
- [x] Connect agency users to the existing NestCRM dashboard and sidebar. Reuse the original pipeline, lead table, inventory cards, and booking log with agency data. Dashboard lead counts, follow-ups, and booking values use the same permissions as the records below them.
- [ ] Bring the remaining legacy form fields and project/tower hierarchy into the agency data model as part of the import. The current agency inventory is one listing per bookable unit.

## Phase 4 · Pilot and release

- [ ] Rehearse migration, backup restoration, and rollback in staging. Pilot with two agencies and verify isolation before opening registration.
- [ ] Add deployment checks, monitoring, and tenant-scoped feature flags. Introduce background work as exports and reminders require it.

## Deployment status

See [Supabase staging setup](./supabase-staging.md) for the migration order, read-only checks, environment configuration, and pilot verification steps. A separate staging project is still needed. No live migrations have been applied for this branch.

The SaaS entry point is the original `/login` screen. Configure Supabase Auth to require email confirmation and send confirmation mail before enabling agency signup. After confirming the email, the user returns to `/login`. The original CRM overview, navigation, pipeline, inventory cards, and booking log are the shared screens. Deploy the full SaaS flow only after legacy data access has been removed and tenant policies have been verified in staging.

The migration chain and the SQL suites under `supabase/tests` passed on disposable PostgreSQL 18 with minimal Supabase Auth and Storage schemas and test roles. The production build and signed-out workspace routes passed locally. Staging still needs to verify deployed PostgREST access, confirmation email delivery, and the full invitation flow with real Supabase sessions.

## Property and booking review

The legacy property screen has an add form and a booking action. It has no edit action, its delete method only changes browser storage, and the database insert does not persist the media fields. The agency portal now has its own property, buyer, booking, and media paths through migrations `006` and `007`. Existing projects, towers, units, contacts, and bookings still need a reconciled import. Avoid mixing data from the legacy screens and the agency portal during the pilot.

Property removal archives the listing and keeps booking history. Cancelling an active booking releases the property. The recorded deposit is an accounting reference. Collecting payments, correcting a confirmed deposit, and issuing refunds need a separate workflow with an audit trail.

The booking tests cover duplicate bookings, stale edits, role checks, cancelled availability, and retained history. The media tests cover database object policies. Real file transfer, signed media playback, and workflows with real Supabase users still need staging verification.

## Product priorities

- Complete the daily agent workflow with a full lead pipeline, assignments, call and viewing notes, reminders, and search. Connect those records to listings and bookings. [Zoho real-estate CRM](https://www.zoho.com/realestate/realestate-crm/)
- Finish the transaction with signed documents, booking history, payment records, and reports that use the same permissions as the underlying lists. [Zoho real-estate workflows](https://www.zoho.com/crm/verticals/real-estate/)
- Use resumable uploads for longer property videos when large files and interrupted connections become part of the pilot. [Supabase resumable uploads](https://supabase.com/docs/guides/storage/uploads/resumable-uploads)
