# NestCRM 3.8 security and onboarding

This supersedes the signup and security instructions in the 3.7 pilot guide. Public company creation remains disabled. The pilot runs on a trusted local computer.

## Upgrading the directory

Apply server/sql/007_security.sql once to the directory after 006. New installs include it. Restart the API and frontend. Existing staff must sign in again. No customer portal credentials change.

Each successful staff sign-in creates a membership for the office and staff UUID if needed. Membership is checked against a server-side session on every protected request. A disabled membership denies access immediately. Staff roles and record scope remain local to each office. Head office directors cannot read other branches automatically. The directory stores the plan and office_limit on the headquarters row. Starter defaults to three offices including headquarters. The local installation still caps total offices at sixteen. No payment collection is integrated.

## First use

- Register a company with the director's email and select **Send code**. Enter the eight digits within ten minutes. The latest code replaces the previous one. Five failed attempts invalidate it.
- Staff registration needs a separate code and director approval. Director-issued staff activation links remain available.
- Under Team Management, create a branch and share its setup address with the named director. They verify the registered email and choose their own password. The address alone grants no access. The branch director can also use **Forgot password** in the correct workspace.
- Under Profile & Settings, select **Manage security**. Add the setup key to a time-based authenticator and confirm with the six digits. Save the one-time recovery code offline. After a recovery sign-in, use your password to disable and re-enroll the authenticator before leaving the session.
- Sessions last up to twelve hours. Password reset invalidates existing staff sessions and keeps two-step verification active. Security history lists the latest six account events.

## Mail and secrets

The development fallback writes the latest code per recipient to a text file under the API operator's home directory in .nestcrm/outbox. This simulates delivery only. Keep the directory private and clear it after testing. Use RESEND_API_KEY and MAIL_FROM with a verified sender for real mail. Production fails closed without delivery configuration. Keep JWT_SECRET stable, high entropy and backed up separately. Its derived keys protect authenticator seeds and challenge hashes. Plan a controlled migration before rotating it. Do not expose development services through a proxy.

## Separate provisioning

For installations using an unprivileged application login, set USE_PREPARED_OFFICES=1 for the API. In a separate trusted maintenance process set DATABASE_URL to the application connection and PROVISION_DATABASE_URL to an administrative connection for the same directory. Run npm run db:prepare-office from server once per spare office. Do not expose the provisioning credential to the web process. The runtime login needs directory privileges and membership in authenticated and anon. The helper rejects superuser, database creation, role creation and RLS bypass privileges on the runtime login. It installs a blank database and registers its UUID only after setup. A failed claim remains reserved for manual inspection to prevent reuse. The development fallback still creates databases directly when prepared mode is off.

## Backup operations

Run from server using a separate maintenance account with read access to every database and the media directory. Set BACKUP_DIR outside the project, BACKUP_KEY to an independent random 32-byte base64 secret and PG_DUMP to the matching PostgreSQL executable if absent from PATH. Keep the key in a separate secure store. The operating system needs tar. Use a direct PostgreSQL URL.

- npm run backup creates one encrypted backup. npm run backup:daily runs immediately then every 24 hours while the worker is running. Supervise the worker independently of the API and alert on missed runs.
- Only consider folders containing complete.json. Each archive is authenticated and verified after writing. Copy complete folders off-site and apply a storage retention policy. No automatic deletion is performed.
- Run node backup.mjs extract <timestamp-folder> <new-private-directory> to decrypt. Preserve the timestamp folder name. Restore main.dump with pg_restore into an empty test directory database and each UUID dump into its matching nest_ database. Restore uploads.tar in the server working directory. Restore the JWT secret separately. Recreate required database roles and check grants before opening access. Revoke customer portal sessions and outstanding activation links after disaster recovery.
- Each database has its own snapshot. Quiesce writes for a coordinated recovery point across databases and media. Periodically drill a full restore.

Before a public rollout, finish per-office database credentials, distributed abuse controls and identity lifecycle management, mandatory director MFA, billing and monitored backup retention. Review staff token storage and implement a secure session cookie strategy with CSRF protection.
