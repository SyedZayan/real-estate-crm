# Staff permissions and customer access

## Staff

Under **Team Management**, open **Permissions** on an active representative. Choose Sales rep, Coordinator or Read only, then adjust individual switches and save. These presets change actions within the sales representative role. They cannot promote someone to director or expand project access. Existing reps start with all existing permissions. Project membership and individual assignments continue to determine record visibility.

- Sales rep enables all eleven switches.
- Coordinator excludes booking, shortlist management, payment account access and NestAI.
- Read only disables lead creation, lead editing, notes and follow-ups, visit changes, reservations, client sharing, document uploads and NestAI. Viewing and downloading already accessible records remains possible.
- Turn off document viewing to also disable uploading. Advanced reports and the payments module are separate permissions. Overview summaries, bookings and basic lead and inventory views remain available. Changes to visits and bookings can still update linked lead stages as part of those actions.
- Director-only operations include team controls, portal invitations, document verification and financial changes. Directors can see the ten most recent permission changes for each rep. Conflicting saves require reopening the editor.

The API checks permissions against the current profile on each request. Visible staff tabs check for permission changes every ten seconds and when the user returns. Turning off client sharing stops the representative from managing shortlists. Revoke existing client links independently.

## Customer portal

Open a lead as a director and select **Customer portal**. Check the recipient, review the linked bookings and visits, optionally select verified agreements, then create a link. Copy it before closing. Deliver it privately to the verified customer. The CRM does not send it automatically.

Anyone with the single-use invitation can activate it within 24 hours. Use **Replace access** or **Revoke access** if the link reaches the wrong person. The session lasts up to seven days in that browser tab. Closing the tab may require a new invitation. Signing out revokes access. Archiving the lead or changing the phone or email also invalidates access.

The portal displays current confirmed bookings linked to that lead, balances, payment schedules, printable statements and receipts, and up to 25 upcoming visits. Only selected, currently verified and unexpired booking agreements can be downloaded. Internal notes, identity files, financial transaction references, staff commissions and other leads are excluded. Portal access is read-only. It cannot initiate payments or change appointments.

API requests after revocation are rejected. Previously downloaded files cannot be recalled. Customer sessions and staff sessions use separate credentials. Invitation secrets are delivered in a URL fragment, cleared from the address bar on opening and stored on the server only as digests. The customer page does not load the staff workspace.

## Setup and checks

Fresh standalone Node databases use the schema installer. For existing installations through 004, apply `server/sql/005_permissions_portal.sql` once in a transaction and rebuild both applications. For external customers use an HTTPS frontend and API, the deployed public API URL, and the correct CORS origin. Localhost links work only on the same computer.

Run `npm --prefix server run test:postgres` for access, invitation replay, customer separation and revocation checks. The isolated browser setup in [Lead operations](lead-operations.md) also tests presets, the invitation screen, customer downloads and sign-out.
