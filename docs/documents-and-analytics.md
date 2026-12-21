# Documents and analytics

## Document library

Open Documents from the sidebar or follow the Documents link on a lead, unit or booking. A file belongs to exactly one record. Everyone who can read that record can access its current files. Confirm the selected record before uploading customer identification. Use a descriptive title without sensitive ID numbers, since the title appears in reminders.

- Attach identity records to leads, agreements to confirmed bookings, and ownership records to units. Use Other for supporting documents.
- PDF, JPEG, PNG and WebP uploads are limited to 8 MB. Images can be previewed. Download PDFs for review.
- Directors verify pending documents or reject them with a reason. Expired documents cannot be verified. Archive obsolete records and upload replacements as new files. Archiving restricts access to directors and retains the original file.
- Expiry reminders appear 30 days ahead and again after expiry. Rejected and archived files are excluded. Verification records a human decision. The system does not authenticate identity documents or perform malware scans.

File bytes are stored separately from the index in PostgreSQL. Both tables enforce record access. File requests require an active session. Downloads use private, no-store responses. Include these tables in backup, retention and capacity planning.

## Reports & Analytics

Select 7, 30, 90, 180 or 365 days, or a custom inclusive range up to 366 days. The chart uses daily, seven-day or 30-day buckets anchored to the first date. The final bucket can be shorter. Metric cards compare the range with the preceding equal number of days. Select a card, move across the chart or use arrow keys to inspect individual buckets. Expand View trend data for exact values.

- Booked value and booking count include currently confirmed sales booked in the selected period and currency.
- Net collections include credited tokens on booking dates and receipts less refunds on their transaction dates. A cancellation can produce negative collections in a later period.
- New leads are unarchived leads created during the period. Conversion uses their current stage. Lead and visit counts cover all currencies. Visit status uses scheduled dates.
- Inventory reflects current access and availability. Project occupancy shows booked units among the ten largest visible projects.
- CSV exports contain summary values. Charts and export use the same scoped snapshot. Refresh after making changes.

## Deployment

The standalone PostgreSQL installer includes this feature. Existing Node databases through 003 require one transactional application of `server/sql/004_documents_reports.sql`. Rebuild both applications. Use `npm --prefix server run test:postgres` for isolated database tests and the browser setup in [Lead operations](lead-operations.md) for mobile workflows.
