# NestCRM 3.9 platform operations

## Installation

Use the directory database for server/sql/008_platform.sql after migration 007. Do not install platform tables in branch databases. Fresh directories include migration 008. The migration preserves existing companies without changing their billing dates or requiring a payment. Legacy companies keep their existing office cap until an owner changes their terms or plan.

Run the following from the repository root in a private interactive terminal, replacing the email with the platform owner's email.

```powershell
npm.cmd --prefix server run platform:init -- owner@example.com
```

Store the generated password securely. Add the separate setup key to an authenticator as a time-based account and clear the terminal. The bootstrap refuses to overwrite an existing owner. Keep an offline recovery copy of the authenticator key. A CRM director account cannot sign in to /platform. A platform session lasts 30 minutes, is kept in browser memory and cannot access CRM records. Refreshing the browser requires another sign-in. Use the refresh button inside the console to refresh data.

## Company lifecycle

New companies receive a 14-day Professional trial followed by three days of grace. Setting REQUIRE_COMPANY_APPROVAL=1 in the API environment puts new companies into pending status. Select Approve in the owner console to start their trial. The separate 3.8 restriction on public provisioning is unchanged.

Head-office directors can use /company for onboarding, public company information, setup links, plan usage and billing. The logo is resized locally. Only publish contact information intended for clients. The welcome message also customizes invitation drafts. The company currency defaults new map listing edits and does not convert historical records. Company time zone is used for dashboard renewal reminders. Billing is in PKR.

Expired workspaces allow reads, security management and renewal. Suspension ends staff sessions and blocks CRM, media, customer portal and shortlist access until resumed. Suspending a company does not stop the billing clock. Plan changes can put an account over quota. Existing data remains accessible, and additional capacity is blocked until usage or the plan changes. Seats include all directors and active sales reps across branches. Storage covers documents and registered unit media. Monthly NestAI counts provider requests, including provider failures, and excludes local priorities.

## Manual billing

Set BILLING_INSTRUCTIONS in the API environment to provide your bank transfer instructions. The platform does not initiate money transfers or automatically reconcile banks.

1. Directors request a monthly invoice or the owner issues a quoted invoice under Companies. A zero list price means a quote is required.
2. After paying, the director submits a bank reference. Check the bank record independently before verifying it in Billing. Void a mistaken invoice before issuing its replacement.
3. Verification applies the invoice tier immediately and adds a calendar month to the later of today and the current paid or trial end. A reference can only be credited once. There is no proration.
4. Apply terms overrides the plan, end date and grace period manually without a payment. These changes appear in Activity.

Monthly recurring revenue shows active subscriptions at their verified monthly price or assigned catalog price for manual terms. It excludes legacy, trial, suspended, grace and expired accounts. This is a subscription metric, not accounting revenue. Active users have an unexpired staff session. The server error counter covers the running API process. Usage is loaded when the owner opens or refreshes the dashboard and every minute while visible, except during actions and confirmations. The owner receives company totals and subscription references, never underlying customer lists or property payments.

## Owner dashboard and checks

Open /platform with the separate owner account. Overview shows signups over six or twelve months, plan distribution, subscription totals and recent activity. Select a review item to open the relevant company or invoice. Refresh to request a new snapshot. If a company connection fails, signed-in user totals cover only responding offices. The email indicator reports configuration only. Verify actual delivery separately before launch.

Approve pending registrations in Companies before issuing invoices or applying subscription terms. Changing the invoice plan fills in its current catalog price. Check the final amount before issuing a quote.

Run `npm.cmd --prefix server run test:company` from the repository root with NEST_FLOW_DATABASE unset for an isolated in-memory check. It exercises a director and two reps, including invitations, listing isolation, booking permissions, duplicate bookings, installments and revocation after deactivation. Verification codes are captured inside the test process.

## Background updates

The current Node API keeps opaque change markers per office and topic in process memory. Signed-in staff check their session and permissions every ten seconds while visible and on return. A successful write changes a marker, prompting affected views to fetch fresh authorized records. Failed writes and normal reads do not change markers. Session checks back off during outages. Changing a role or permission resets the active workspace view to close actions that may no longer be allowed.

Every two minutes the active staff views also recheck their data for direct database edits or changes handled by another process. For multiple replicas use sticky routing or shared change markers to avoid unnecessary refreshes between servers. The API checks authorization on each operation independently of the browser refresh interval. The platform and customer overview use separate one-minute checks.

## Deployment boundaries

This release keeps the trusted local pilot configuration. Before internet exposure complete the deployment controls in security-onboarding.md. Protect the owner console with TLS and network controls, plan recovery for the single operator, monitor backups and failed requests, and test expected concurrent load. Run the production frontend build and server test:postgres suite before deployment.
