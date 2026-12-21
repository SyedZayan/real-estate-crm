# NestCRM 3.6 and 3.7 local pilot

## Using the pilot

1. Use the existing sign-in with workspace **main** to keep using the original company. The directory migration leaves records and uploads in place.
2. Choose **Register a company** on the login screen. Save the unique workspace code and the director credentials. The first workspace is the head office. Registration creates an empty database and returns to the appropriate login.
3. As a head office director, open **Team Management → Add branch**. Each branch has its own director credentials and team. Switch by signing out and opening a workspace code. Bookmark `/login?w=your-code`. A director in one office has no automatic access to another office's CRM.
4. Invite staff from the appropriate office. Assign project, listing and action permissions there. Customer portal and shortlist links carry the workspace code. No messages are sent automatically.
5. Open NestAI **My priorities** for up to ten upcoming visits and due or overdue follow-ups. Times are UTC. **Visit coaching** sends your instructions and scoped visit status counts over the previous 30 days to Groq. No automatic background AI calls are needed. Review the suggestions before use.

## Data and operations

Install the Node schema normally for fresh installations. On an existing installation through migration 005, apply `server/sql/006_branches.sql` once to the original database. The API expects a direct PostgreSQL URL. Local creation requires development mode, a loopback request, local PostgreSQL and installation privileges. Production creation is disabled. The pilot limits the directory to 16 offices including main, serializes creation and allows one attempt per IP every 15 seconds.

The original database holds the directory in public.crm_branches. A headquarters row references itself. Branches reference their headquarters. Directory entries map public workspace codes to server-generated UUIDs. A named office uses a separate database named nest_ followed by the UUID without hyphens and a separate uploads/<UUID> directory. The API uses a request-scoped pool, validates signed sessions and media against the office ID and enforces the existing role policies inside that office. Each office pool opens on demand with up to four connections and a 30-second idle timeout. Main uses its existing pool.

PostgreSQL database creation runs outside the directory transaction. An interrupted setup can leave an unregistered database. Reconcile generated database names against committed directory rows before retrying. Keep the directory, databases and corresponding media together in backups. Apply future application migrations to every database. Keep workspace codes immutable.

## Before public signup

- Move provisioning into a separate privileged worker with idempotent jobs, recovery, migration tracking and a per-office database role. Remove database creation and superuser privileges from web processes.
- Verify email ownership before activation. Replace director-created passwords with single-use setup invitations. Add MFA, reset and revocable sessions, abuse controls and audit logs.
- Add organization memberships for staff working in multiple offices, explicit grants for consolidated reporting, plan quotas, billing and lifecycle controls.
- Configure TLS, private object storage, retention and deletion workflows, tested restore procedures and per-company AI consent. Test concurrent connections, backup recovery and isolation under realistic load.
- Keep registration off public proxies until these controls are in place. Local pilot registration trusts the local operator. Email addresses entered during setup are unverified.

## Verification

Run `npm run build` and `npm --prefix server run test:postgres`. The latter uses disposable PGlite databases and a stub for visit coaching. For mobile browser coverage set BROWSER_TEST=1, CORS_ORIGIN=http://127.0.0.1:3198 and provide playwright-core and Chrome. Tests use ports 3198 and 4117.
