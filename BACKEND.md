# NestCRM database and backend guide

This guide covers the repository through [migration 015](supabase/migrations/015_visits_payments.sql). Check the target database before assuming a migration is deployed. The numbered [SQL migrations](supabase/migrations) define the schema, grants, triggers and policies. Later migrations replace some earlier definitions.

## Where a request goes

1. [SessionGate](src/components/layout/SessionGate.tsx) restores the signed-in profile. [DashboardShell](src/components/layout/DashboardShell.tsx) controls staff navigation and access to the assistant. Public property links use a separate page.
2. The [CRM service](src/lib/crm-service.ts) uses the [browser client](src/lib/supabase/client.ts) for ordinary Supabase queries. A table query goes through PostgREST to PostgreSQL. An RPC calls a named database function. Many actions therefore have no corresponding Next.js API endpoint.
3. PostgreSQL checks table privileges and row-level security (RLS). Security-invoker views use the caller’s access. Security-definer functions can run with elevated privileges, so check their execute grants, caller checks and returned fields when changing them.
4. Next.js [route handlers](src/app/api) handle operations requiring server credentials or an external service. The [server client](src/lib/supabase/server.ts) uses session cookies to act as the signed-in user.

## Data model

The diagram shows the main relationships. IDs are UUIDs unless noted. A connecting line represents a relationship, not a cascade-delete instruction.

```mermaid
erDiagram
  AUTH_USERS ||--o| PROFILES : identifies
  AUTH_USERS ||--o{ MAP_PROJECT_ACCESS : receives
  PROJECTS ||--o{ MAP_PROJECT_ACCESS : authorizes
  PROJECTS ||--o{ BUILDINGS : contains
  PROJECTS ||--o| PROJECT_MEDIA : stores
  BUILDINGS ||--o{ UNITS : contains
  UNITS ||--o| UNIT_LOCATIONS : maps
  PROFILES o|--o{ UNITS : assigned
  PROFILES o|--o{ LEADS : handles
  LEADS ||--o{ LEAD_NOTES : records
  LEADS ||--o{ LEAD_ACTIVITY : tracks
  LEADS ||--o{ BOOKINGS : requests
  UNITS ||--o{ BOOKINGS : reserves
  PROFILES ||--o{ CLIENT_SHARES : creates
  LEADS ||--o{ SITE_VISITS : attends
  UNITS ||--o{ SITE_VISITS : viewed
  PROFILES ||--o{ SITE_VISITS : hosts
  BOOKINGS ||--o{ INSTALLMENTS : schedules
  INSTALLMENTS ||--o{ RECEIPTS : collects
```

| Table | Key and business fields | Meaning |
| --- | --- | --- |
| auth.users | id | Supabase Auth owns credentials and sessions. |
| profiles | id matches auth.users.id, full_name, email, phone, avatar_url, role | Staff identity. A signup trigger creates the profile. |
| map_project_access | user_id + project_id, can_edit | One membership per user and project. Editing is a separate flag. |
| projects | id, name, city, location, status, description, featured_image | Development and its default presentation. |
| buildings | id, project_id, name, total_floors | Building within a development. |
| units | id, building_id, unit_number, listing_name, type, floor, area_sqft, price, status, assigned_to, updated_at, media | Sellable inventory. Unit numbers are unique within a building. The display name can change independently. |
| unit_locations | unit_id, country, city, neighborhood, address, lat, lng, currency, purpose, bedrooms, bathrooms, images | Optional one-to-one map and listing details. A unit can exist without a pin. |
| project_media | id matches project, media | Project gallery references. Media files live in storage. |
| leads | id, assigned_to, created_by, stage, priority, source, lost_reason, archived_at | Customer contact details, ownership and pipeline state. Preferences include currency, budget range, type, city, locality, purpose, minimum rooms and area. |
| lead_notes | id, lead_id, author_id, note, task_type, follow_up_date, is_completed, completed_at, completed_by | Notes and scheduled work share a table. |
| lead_activity | bigint id, lead_id, actor_id, actor_name, happened_at, event, changes | Trigger-generated timeline. JSONB changes describe tracked edits and mask contact changes. |
| notice_reads | user_id + notice | Per-user read receipts for computed inbox items. |
| bookings | id, lead_id, unit_id, booked_by, booking_date, booking_amount, status, reserved_price, currency, agent_name | Reservation history. A partial unique index permits only one confirmed booking per unit. |
| client_shares | token, owner_id, units, title, contact, expires_at, revoked_at, opens | Ordered UUID array of selected units. Array entries have no individual foreign keys. The public query rechecks them on every open. |

## Who can see what

NestCRM uses a shared workspace. Project membership scopes inventory. Leads have no project ID. This schema does not provide company-level tenant isolation.

- New profiles start pending under migration 007. A director can approve or deactivate staff. The team_director check requires an admin with edit access to at least one project. Team administration uses team_members, team_access and team_assign.
- Admins see inventory in authorized projects. A sales rep needs both project membership and assignment to the unit. Unassigned units stay with admins. Check listing_reps and project membership if the assignment menu is empty.
- The can_work_lead function controls lead access. Directors can work across the workspace. Active reps with project access work on their assigned leads. Assigning a unit does not assign a lead.
- Public links expose the output of open_share. Treat the URL as a bearer credential. Anyone with it can view eligible items until expiry or revocation.

## Main workflows

### Inventory, map and media

Use create_inventory_project to create inventory and edit_listing to change listing details. Pass the last observed updated_at for optimistic concurrency. If another editor saved first, reload before retrying. Media edits use edit_listing_media. Private uploads use the unit-media bucket and signed URLs. Use preview images for browsing and load full media on demand.

The mapped_units view combines inventory with location details. search_mapped_units applies map bounds and filters. For missing pins, check role, membership, assignment, location row and current map bounds in that order.

### Leads, matching and follow-ups

Lead writes check normalized phone numbers and email for duplicates. Advisory locks coordinate concurrent checks. Archive via archived_at to preserve history. Triggers record changes in lead_activity. log_lead_contact records a contact action, which does not prove delivery.

match_properties(target, skip_rows) uses the lead’s preferences against visible available mapped units. It compares currency, purpose, city, type, budget and minimum specifications, then prioritizes locality and price. Missing preferences can broaden results.

follow_up_queue presents scheduled notes. change_follow_up takes a task ID, expected timestamp and next due date. The inbox view combines reminders, assignments and bookings with notice_reads. Marking a notice read leaves the task open.

### Reservations and reporting

Call book_property_unit for reservations. It checks access and locks the relevant records before the internal booking operation changes inventory, lead stage, booking and note together. A failure rolls back the transaction. Preserve booked units when refreshing demo data.

dashboard_summary takes day_start and day_end from the reporting client. Compare results under the same role and date range. booking_totals separates currencies. The booking amount is the token amount. The reserved price records property value. Neither measure establishes recognized revenue.

### Site visits and installment tracking

Apply 015 once after 013. It renames the existing inbox view to crm_inbox and adds visit reminders through a replacement inbox view. No historical follow-up notes are converted. The new routes require a configured Supabase workspace.

- /visits reads visit_counts for month markers and visit_calendar for the selected day or upcoming appointments. Times are stored as timestamptz and displayed in the device time zone. Each site_visits row links lead_id, unit_id and agent. A director can host or select a rep assigned to both records. Reps can schedule their own visits. Access follows current assignments.
- save_visit checks availability, overlapping times and the expected revision. It writes the visit and lead_activity event together. Completed, cancelled and no-show records are closed. The inbox includes scheduled visits starting within one hour and unresolved ones up to a day old. A new revision resets read status. Reminders stay in the portal.
- /payments reads payment_accounts for confirmed bookings visible under booking policies. Only directors with project access can write. plan_payments creates one immutable schedule per booking. The installment key is (booking_id, seq). Monthly dates use the original due day clamped to month end. The last installment absorbs rounding. A verified token credit is stored on the first row and deducted once from the reserved price. A plan requires a positive remaining balance.
- record_payment locks the booking and inserts a receipt linked to the installment by both key columns. References are unique across the workspace ignoring case and surrounding spaces. Partial payments are supported. Reversals, refunds and payment processing are outside this ledger. Cancelled bookings leave the active view while their records remain stored.
- Run scripts/test-unit-map.mjs with PGlite for database regression tests. After a production build, scripts/test-operations.cjs uses Chrome with mocked Supabase responses to exercise the mobile forms.

### Client links and brochures

Migration 014 adds make_share for 1–10 available units and lifetimes of 1, 3 or 7 days. The creator can revoke a link. On /share/[token], open_share checks expiry, revocation, current owner role, membership, assignment and availability. Booked or inaccessible units drop out. Opens count requests, including repeat visits.

The response includes agent name, chosen contact, listing details, public image references and coordinates rounded to two decimals. Keep private storage links out of public image fields. Brochures are generated on demand. Revoking the link cannot recall an already downloaded PDF.

## Server endpoints and NestAI

| Endpoint | Behavior |
| --- | --- |
| POST /api/team/invite | Checks team_director with the caller session before using the server admin client to send a Supabase invitation. |
| POST /api/nestai | Validates origin, JSON, action, session and role. Loads scoped context and calls Groq server-side. Rate limits are per running instance. |
| GET /api/health | Performs a small leads read or reports mock mode. Success alone does not verify every permission. |
| GET and POST /api/users | Local demo account persistence. Disabled when Supabase is configured. |

NestAI is a staff tool. [The handler](src/app/api/nestai/route.ts) sets the audience using the verified profile and action. [The assistant panel](src/components/nestai/Assistant.tsx) separates editable drafts from staff guidance.

| Action | What goes to Groq in addition to the task and user prompt |
| --- | --- |
| search | Filter schema. The server queries visible inventory using the structured result. |
| message | Lead preferences without name, contact, stage or priority. |
| insights | Preferences, stage and priority for internal coaching. |
| listing | Selected specifications and price of an available mapped unit. |
| briefing, ask | Dashboard aggregates for the requested reporting day. |

Free text goes to Groq. Leave out identifying details, credentials and confidential notes. The route does not save a transcript, send messages to clients or publish answers to shares. Staff must review any copy they choose to distribute.

## Deployment and checks

1. Configure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY or NEXT_PUBLIC_SUPABASE_ANON_KEY. Missing configuration can select demo mode. Keep SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY for invitations and GROQ_API_KEY for NestAI exclusively on the server.
2. Compare deployed migrations with the repository. Apply missing scripts in order to a test database first. Avoid rerunning existing function definitions blindly. Review legacy anonymous permissions from 002 and 003 before exposing a deployment.
3. Migrations 001–003 set up the base and demo access, 004–007 cover mapping and staff permissions, 008–010 cover leads, media and reservations, and 011–014 add history, tasks, matching and sharing. Demo data scripts are separate.
4. Test with a director, two reps and a signed-out browser. Reassign a unit and confirm the previous rep loses it. Check a lead from the other rep’s session. Confirm a revoked share returns no listings and anonymous NestAI requests fail.
5. For SQLSTATE 42501, check the operation’s grants and RLS policies under the affected user. For 42723, compare the installed function signature and migration history. For missing RPCs, check deployment and PostgREST schema cache. Never put a service key in the browser to resolve access errors.
