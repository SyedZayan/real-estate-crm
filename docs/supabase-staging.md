# Supabase staging setup

Use a separate Supabase project and a preview deployment for the SaaS pilot. Use sample records and test email addresses for the first round. Send only the staging project reference when coordinating setup. Keep credentials in environment settings.

## Prepare the database

1. Create a fresh staging project and open its SQL Editor. Confirm that the project header identifies staging before applying any changes.
2. Run `supabase/check_saas_setup.sql` first to see what is already present. Stop if the project has an unexpected mix of existing objects and missing migrations so the history can be reconciled.
3. On a fresh project, run the complete contents of `001_initial_schema.sql` from `supabase/migrations`. It creates the original Supabase profile trigger required by the current app. Skip the legacy demo grants in `002_allow_anon_access.sql` and `003_profiles_demo_access.sql` for this manual staging setup.
4. Run migrations `004` through `011` in order. Run one complete file at a time and confirm it succeeds before continuing. These files change the staging database. The invitation tests for migrations `005` and `009` apply before `011`, which replaces direct invitation acceptance with owner approval.
5. Re-run `supabase/check_saas_setup.sql`. The SaaS relations should be present, `property-media` should be private, and the legacy anonymous policies should be absent. The legacy authenticated flows still exist, so keep this staging project on sample data. If switching to the Supabase CLI later, reconcile its migration history with the manual setup before using `db push`.

## Connect and test the preview

1. Configure the preview with `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from the staging project. The application also accepts the legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY` in place of the publishable key.
2. In Supabase Auth, enable email confirmation and set the preview’s `/login` URL as the Site URL. Verify that confirmation emails arrive before asking anyone to use the portal. Supabase’s built-in mail service only sends to project team addresses. Configure custom SMTP for other testers.
3. At `/login`, choose **Register Agency**, enter the agency and owner details, verify the owner email, then sign in. Copy the agency code from the dashboard or **Team**.
4. Each salesperson chooses **Join Agency**, enters the same code with their own email, verifies their email, and signs in. Their requests should be pending until the owner approves them in **Team**. Verify that pending or declined users cannot enter the CRM and that approved salespeople can sign in. Verify that removing and restoring salesperson access also takes effect.
5. Create ten leads, assign one to the first salesperson, and confirm their search count is one. Open an unassigned lead URL as that salesperson and expect a 404. Add a note and follow-up, reassign the lead to the second salesperson, and check that access follows the assignment.
6. Add a property, upload a sample photo and video, book it against an assigned lead, and cancel it as an admin. Create a second agency and verify that its users cannot open the first agency’s lead, property, or private media through the app.

References for setup and migration history. [Supabase database migrations](https://supabase.com/docs/guides/deployment/database-migrations) · [Supabase Auth configuration](https://supabase.com/docs/guides/auth/general-configuration) · [Supabase custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)
