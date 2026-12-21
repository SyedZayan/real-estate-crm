# NestCRM 4.0 · Single-server deployment

## Run on your existing Windows machine

Start the local PostgreSQL service. From PowerShell in the project root run `npm.cmd run dev:all` and open http://localhost:3000/login. Keep your existing server/.env and .env.local. Ctrl+C stops processes started by the launcher. Occupied ports are skipped. Verify http://localhost:3000/api/health returns ok. For a fresh checkout install dependencies first with `npm.cmd ci` and `npm.cmd --prefix server ci`. Development uses local configuration and must stay private.

## Prepare a new staging server first

Use a clean dedicated Ubuntu 24.04 LTS x64 VM with systemd and SSH key access. Start with 2 vCPU and 4 GB RAM for a small pilot, preferably 8 GB for on-host builds. Size disk for uploads, builds and daily backups. The host is a single point of failure. Keep the existing CRM running separately. The installer creates empty databases and leaves existing local data where it is.

1. Point a dedicated hostname such as crm.example.com directly to this server. Only publish IPv6 if it works. Restrict SSH to your management IP or VPN. Allow public TCP 80 and 443. Keep 3000, 4000, 5432 and 2019 private. See [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https).
2. On Ubuntu run the commands below. Use a fresh local PostgreSQL cluster on 5432 with password authentication over loopback. Install [Node.js 24](https://nodejs.org/en/download) system-wide with npm under /usr/bin and [Caddy from its stable Debian repository](https://caddyserver.com/docs/install#debian-ubuntu-raspbian) with its systemd service. The proxy was tested using Caddy 2.11.9. Use maintained patch versions.
3. Verify your sending domain in Resend. Prepare a sending-only key and sender address. Optionally prepare a public Mapbox token restricted to this hostname. Enter keys only at the server prompts. Keep the production and staging accounts and secrets separate.

```bash
sudo apt update
sudo apt install -y postgresql postgresql-client ca-certificates curl openssl tar
sudo systemctl enable --now postgresql
# After installing Node and Caddy
/usr/bin/node -v
/usr/bin/npm -v
caddy version
pg_dump --version
sudo -u postgres psql -c 'select version()'
```

## Ship the release

From the Windows source directory run the commands below. Replace deploy and the hostname with your SSH user and server. Check the SSH host fingerprint through the provider before trusting it.

```powershell
npm.cmd run release:pack
scp nestcrm-release.tar.gz nestcrm-release.tar.gz.sha256 deploy@crm.example.com:
ssh deploy@crm.example.com
```

In your private SSH session, compare the printed hash with the local release, then run the following. Use your real owner email. The owner command prints the password and authenticator setup key once. Save both securely and enroll an authenticator immediately. Never record this terminal.

```bash
sha256sum -c nestcrm-release.tar.gz.sha256
mkdir -m 700 nestcrm-4.0
tar -xzf nestcrm-release.tar.gz -C nestcrm-4.0
cd nestcrm-4.0
sudo bash deploy/server.sh init crm.example.com
sudo bash deploy/server.sh status
curl -fsS https://crm.example.com/api/health
sudo bash deploy/server.sh owner owner@example.com
```

Stop on any error. If initialization stops midway inspect logs and existing files before proceeding. The installer refuses to overwrite existing state. On disposable staging, retry on a clean VM. Never delete an installation containing customer records.

## Activate the first company

1. Sign in at /platform with the platform owner credentials and authenticator. The owner manages companies and billing. Staff sign in separately.
2. Run `sudoedit /etc/nestcrm/api.env`. Set `PUBLIC_REGISTRATION=1` during onboarding. Keep `REQUIRE_COMPANY_APPROVAL=1`. Optional settings are GROQ_API_KEY for NestAI and BILLING_INSTRUCTIONS for manual billing. Run `sudo systemctl restart nestcrm-api`.
3. Visit /register, verify a real inbox and create a director. Approve the company from /platform. Save the team sign-in link shown after registration. Open it and enter the director email and password, then the emailed code. Share [Getting started](getting-started.md) with your team. Enroll an authenticator from the profile. Test recovery and sign-out. Close registration again with PUBLIC_REGISTRATION=0 and restart the API if onboarding by invitation.
4. Two empty offices are prepared initially. Run `sudo bash deploy/server.sh prepare` once per extra office before signup or branch creation. Check remaining capacity with status. Pending registrations consume capacity. The pilot limit is 16 directory entries including main. Failed claims stay quarantined.
5. Before opening access, exercise company boundaries with two test companies, upload and retrieve files, test maps, client links and portal activation, and verify real email delivery. Restrict /platform and /api/v1/platform/* to a management network where possible. Confirm HTTPS and redirects, test restart and backup recovery and measure load on representative data.

## Operations

Caddy compresses responses and routes /api/v1/* to the API. Other requests go to Next.js. Services listen on loopback. API responses are private and uncached. Browser sign-in pairs an HttpOnly cookie with a separate proof. Keep the same HTTPS origin throughout. Avoid adding a cache in front of private routes. See [Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting).

```bash
sudo bash deploy/server.sh status
sudo journalctl -u nestcrm-api -u nestcrm-web -u caddy --since '15 min ago'
sudo systemctl list-timers nestcrm-backup.timer
sudo systemctl start nestcrm-backup
sudo journalctl -u nestcrm-backup -n 20
```

Monitor /api/health from outside the host for a 200 response and status ok. /api/v1/live checks the API process only. Alert on errors, latency, disk and memory pressure, database connection usage, low ready-office count and missing completed backups for over 26 hours. Patch the host regularly. Builds and restarts can affect users. Schedule updates during quiet periods.

### Backups and recovery

Daily encrypted backups run around 02:30 server time under /var/backups/nestcrm. Only copy completed timestamp directories containing complete.json. Preserve their names. Automate off-host copies with restricted access, define retention and monitor free space. The installer does not configure external storage or prune old backups. Save /etc/nestcrm in a separate encrypted vault, especially BACKUP_KEY and JWT_SECRET. Losing these can make backups or MFA secrets unusable. Protect the original release as well.

Test recovery on a disconnected clone with a matching PostgreSQL toolchain and dedicated roles. Use a private root shell with the recovered backup.env and script. Replace the timestamp. Extract only into a new private directory.

```bash
umask 077
cd /var/lib/nestcrm
/usr/bin/node --env-file=/etc/nestcrm/backup.env /opt/nestcrm/current/server/backup.mjs extract /var/backups/nestcrm/TIMESTAMP /root/restore-test
pg_restore --list /root/restore-test/main.dump
```

Create fresh databases owned by nest_runtime. Restore main.dump to nestcrm and each UUID.dump to nest_ followed by the UUID without hyphens using pg_restore --exit-on-error as the runtime owner. Reapply database connection restrictions. Restore uploads.tar under /var/lib/nestcrm with nestapi ownership and group read access. Verify company mappings, MFA, attachments and financial totals before cutover. Sessions are excluded. Review outstanding client and portal links. Separate dumps and files are captured sequentially. Pause writes during a final migration backup. Never restore on top of a running system.

### Existing offices and the first property

Fresh databases include server/sql/009_first_property.sql. For installations created before this fix, back up the directory and offices, then run this SQL file as the database owner in each office and any prepared database before updating the app. It lets an admin manage a team and create the first property when the entire office has no projects. Once a property exists, the director check requires an editable project. Verify the first property grants its creator edit access before assigning units. The application update command does not run SQL migrations.

### Updates

Extract the next verified release into a separate directory. For schema-compatible application updates run `sudo bash deploy/server.sh update` there. This builds before switching, takes a backup, restarts services and checks readiness. Use `sudo bash deploy/server.sh rollback` to switch back after a successful update. Rollback affects only application files. Database, proxy and systemd changes require a separate reviewed migration. Keep the previous release until verification is complete. Confirm public health and sign-in after every change.

### Local verification from source

Run `npm.cmd --prefix server test`, `npm.cmd --prefix server run test:production`, `npm.cmd --prefix server run test:postgres` and `npm.cmd run build`. The isolated production tests use simulated email. A real Linux staging deployment, recovery drill, public TLS and load test are release gates before accepting real customers.
