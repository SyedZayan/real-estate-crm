# Lead management and communication

## Setup

New standalone PostgreSQL databases include these features through the server schema installer. For an existing Node database with migrations through 015 and Node auth installed, run `server/sql/002_lead_operations.sql` in one transaction using the database owner. Rebuild and restart the API and frontend. The migration preserves the existing inventory and does not schedule calls retroactively.

## Leads & Pipeline

- Directors can choose **Round robin** or a manual owner when adding a lead. Each director has an independent rotation over verified sales reps with project access in their team. Failed transactions leave the rotation unchanged. A rep creating a lead owns it.
- **Lead tools** shows open leads in order of oldest activity first. The score is computed separately from the priority set by the agent. Lost leads and leads with seven days of inactivity score cold. Recent visits, negotiations, bookings and interested leads with a maximum budget score hot. Other leads score warm.
- **Inactive** shows open leads with at least seven days without recorded activity. The director and authorized owner see an inbox reminder. Opening a message draft does not reset inactivity.
- **Recovery** lists lost leads and their reasons. A director can select leads and move them back to an open stage. Reopening, restoring or creating an open lead schedules a call in 24 hours. Booking, archiving or losing a lead clears its outstanding automatic call. Manually scheduled tasks stay intact.
- Directors can apply a stage or owner change to the selected page of up to 50 leads. A stale selection cancels the batch. Booking requires the reservation workflow.
- **Sources** counts all accessible, unarchived leads. Conversion is the percentage currently in Booked.
- **Import CSV** accepts up to 100 leads per file and requires a director. Use the template and format phone numbers as text to retain leading zeros. Supported sources are Website, Walk-in, Referral, Social Media, Real Estate Portal and Cold Call. Missing source and currency default to Website and PKR. Duplicate contacts, including archived contacts, cancel the import. **Export selected** downloads contact and property preferences for the selected leads.

## Communications

Open a lead, choose **WhatsApp** or **Email**, select a template and review the recipient and message. Email requires a saved address. Templates include upcoming visits, outstanding installments and up to 25 recent active client links. Create a client link in Inventory first. A client link grants access to the shared shortlist until it expires or is revoked.

Opening the external composer passes the draft to Gmail or WhatsApp. Send it there, then choose **Mark as sent**. Use **Log reply** for incoming messages. The activity timeline stores drafts, manually confirmed messages and replies with their author and time. Anyone with access to the lead can see this history.

Reminders are internal. Visits appear one hour ahead. Installments appear three days before the due date and generate a separate overdue alert. Fully paid installments disappear. The CRM does not send unattended customer messages, sync inboxes or verify delivery.

## Verification

Run `node scripts/test-lead-csv.mjs` with Node 24, `npm --prefix server test`, `npm --prefix server run test:postgres` and `npm run build`. For mobile integration tests, install Playwright Core and Chrome, build with the local API URL, set `CORS_ORIGIN=http://127.0.0.1:3198` and `BROWSER_TEST=1`, then run the PostgreSQL test again. The browser uses the isolated test server and blocks external destinations.
