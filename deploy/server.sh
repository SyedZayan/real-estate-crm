#!/usr/bin/env bash
# Dedicated Ubuntu host. Run with sudo from an extracted, verified release.
set -Eeuo pipefail
umask 027
cd "$(dirname "$0")/.."
[[ $EUID == 0 ]] || { echo "Run with sudo."; exit 1; }
base=/opt/nestcrm
etc=/etc/nestcrm
state=/var/lib/nestcrm
action=${1:-help}
domain=${2:-}
die(){ echo "$*" >&2; exit 1; }
preflight(){
  for bin in node npm tar openssl psql pg_dump systemd-run caddy curl runuser; do command -v "$bin" >/dev/null || die "Missing $bin"; done
  /usr/bin/node -e "if(+process.versions.node.split('.')[0]!==24) process.exit(1)" || die "Install Node 24 at /usr/bin/node."
  [[ -x /usr/bin/npm ]] || die "Install npm at /usr/bin/npm."
  systemctl is-active --quiet postgresql || die "Start PostgreSQL first."
  [[ -f /etc/caddy/Caddyfile ]] || die "Install Caddy with its systemd service."
  [[ -f server/package-lock.json && -f package-lock.json ]] || die "Extract the release first."
}
makeuser(){
  if ! id "$1" >/dev/null 2>&1; then useradd --system --user-group --home-dir /nonexistent --shell /usr/sbin/nologin "$1"; fi
}
build(){
  local release
  release=$(mktemp -d "$base/releases/release-XXXXXXXX")
  tar -cf - src public package.json package-lock.json tsconfig.json postcss.config.mjs next.config.ts components.json server/src server/sql server/tsconfig.json server/backup.mjs server/package*.json server/migrations | tar -C "$release" -xf -
  chown -R nestbuild:nestbuild "$release"
  local token
  token=$(cat "$etc/map-token")
  (
    cd "$release"
    runuser -u nestbuild -- env -i HOME=/var/cache/nestbuild PATH=/usr/bin:/bin NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_API_URL=/api/v1 NEXT_PUBLIC_MAPBOX_TOKEN="$token" bash -ec '
      umask 022
      npm ci --no-fund --no-audit
      npm ci --prefix server --no-fund --no-audit
      npm run --prefix server build
      npm run build
    '
    mkdir -p .next/cache
    chown -R root:root "$release"
    chmod -R a+rX "$release"
    chown -R nestweb:nestweb .next/cache
  )
  next="$release"
}
switch_to(){
  local target=$1
  [[ -d "$target/.next" && -f "$target/server/dist/index.js" ]] || die "Invalid release"
  ln -s "$target" "$base/change-$$"
  mv -Tf "$base/change-$$" "$base/current"
}
healthy(){
  for attempt in {1..30}; do
    if curl -fsS --max-time 3 http://127.0.0.1:3000/api/health >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  return 1
}
units(){
  install -m 644 deploy/nestcrm-*.service deploy/nestcrm-backup.timer /etc/systemd/system/
  systemctl daemon-reload
}
job(){
  local script=$1; shift
  local options=(--wait --collect --quiet --uid=nestapi --working-directory="$state" -p "EnvironmentFile=$etc/api.env" -p NoNewPrivileges=yes)
  if [[ "$script" == owner ]]; then options+=(--pty); else options+=(--pipe); fi
  if [[ "$script" == prepare-office ]];then options+=(-p "EnvironmentFile=$etc/provision.env");fi
  systemd-run "${options[@]}" /usr/bin/node "$(realpath "$base/current")/server/dist/$script.js" "$@"
}
case "$action" in
 init)
  preflight
  [[ "$domain" =~ ^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$ ]] || die "Supply a single lowercase DNS name"
  [[ ! -e "$etc" && ! -e "$base" && ! -e "$state" && ! -e /var/backups/nestcrm && ! -e /etc/caddy/nestcrm.conf ]] || die "Existing setup detected. Use update or inspect the partial installation."
  existing=$(cd / && runuser -u postgres -- psql -XAt -v ON_ERROR_STOP=1 -c "select exists(select 1 from pg_roles where rolname in ('anon','authenticated','nest_runtime','nest_provision')) or exists(select 1 from pg_database where datname='nestcrm')")
  [[ "$existing" == f ]] || die "Use a fresh, dedicated PostgreSQL cluster."
  read -rp 'Verified Resend sender email: ' sender
  [[ "$sender" =~ ^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+$ ]] || die "Invalid sender"
  read -rsp 'Resend API key: ' mail; echo
  [[ "$mail" =~ ^re_[A-Za-z0-9_-]+$ ]] || die "Check Resend key"
  read -rp 'Restricted public Mapbox token (blank to skip): ' map
  [[ -z "$map" || "$map" =~ ^pk\.[a-zA-Z0-9_.-]+$ ]] || die "Use a public Mapbox key"
  for u in nestapi nestweb nestbackup nestbuild; do
    if id "$u" >/dev/null 2>&1; then die "Existing system account $u. Use a clean host."; fi
  done
  for u in nestapi nestweb nestbackup nestbuild; do makeuser "$u"; done
  install -d -m 755 "$base" "$base/releases" "$state"
  install -d -m 750 -o nestapi -g nestapi "$state/uploads"
  install -d -m 700 -o nestbuild -g nestbuild /var/cache/nestbuild
  install -d -m 700 -o nestbackup -g nestbackup /var/backups/nestcrm
  install -d -m 700 "$etc"
  printf '%s\n' "$map" > "$etc/map-token"
  build
  runtime=$(openssl rand -hex 32)
  provision=$(openssl rand -hex 32)
  db="postgresql://nest_runtime:$runtime@127.0.0.1:5432/nestcrm"
  umask 077
  cat > "$etc/api.env" <<EOF
NODE_ENV=production
PORT=4000
DATA_MODE=postgres
DATABASE_URL=$db
DATABASE_SSL=false
JWT_SECRET=$(openssl rand -hex 48)
CORS_ORIGIN=https://$domain
RESEND_API_KEY=$mail
MAIL_FROM=$sender
USE_PREPARED_OFFICES=1
PUBLIC_REGISTRATION=0
REQUIRE_COMPANY_APPROVAL=1
EOF
  echo "PROVISION_DATABASE_URL=postgresql://nest_provision:$provision@127.0.0.1:5432/nestcrm" > "$etc/provision.env"
  cat > "$etc/backup.env" <<EOF
DATABASE_URL=$db
DATABASE_SSL=false
BACKUP_KEY=$(openssl rand -base64 32)
BACKUP_DIR=/var/backups/nestcrm
EOF
  umask 027
  (cd / && runuser -u postgres -- psql -X -v ON_ERROR_STOP=1 <<SQL
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE nest_runtime LOGIN PASSWORD '$runtime';
GRANT anon,authenticated TO nest_runtime;
CREATE ROLE nest_provision LOGIN CREATEDB PASSWORD '$provision';
GRANT nest_runtime TO nest_provision;
CREATE DATABASE nestcrm OWNER nest_runtime;
REVOKE CONNECT ON DATABASE nestcrm FROM PUBLIC;
GRANT CONNECT ON DATABASE nestcrm TO nest_provision;
SQL
  )
  switch_to "$next"
  job schema
  job prepare-office
  job prepare-office
  units
  systemctl enable --now nestcrm-api nestcrm-web
  healthy || die "Check journalctl -u nestcrm-api -u nestcrm-web"
  systemctl start nestcrm-backup
  systemctl enable --now nestcrm-backup.timer
  sed 's/{$NEST_DOMAIN}/'"$domain"'/' deploy/Caddyfile > /etc/caddy/nestcrm.conf
  chmod 644 /etc/caddy/nestcrm.conf
  cp -p /etc/caddy/Caddyfile "$etc/Caddyfile.original"
  printf '\nimport /etc/caddy/nestcrm.conf\n' >> /etc/caddy/Caddyfile
  caddy validate --config /etc/caddy/Caddyfile || { cp -p "$etc/Caddyfile.original" /etc/caddy/Caddyfile; die 'Proxy validation failed'; }
  systemctl enable --now caddy
  systemctl reload caddy
  echo "Ready. Create the platform owner before enabling registration."
  ;;
 owner)
  [[ -n "$domain" ]] || die "Provide the owner email"
  job owner "$domain"
  ;;
 prepare) job prepare-office ;;
 update|rollback)
  preflight
  old=$(realpath "$base/current")
  if [[ "$action" == update ]]; then build; else next=$(cat "$etc/previous");fi
  systemctl start nestcrm-backup
  switch_to "$next"
  if systemctl restart nestcrm-api nestcrm-web && healthy; then
    printf '%s\n' "$old" > "$etc/previous"
  else
    switch_to "$old"
    systemctl restart nestcrm-api nestcrm-web
    die "Release failed health check. Reverted to previous application."
  fi
  ;;
 status)
  systemctl is-active nestcrm-api nestcrm-web caddy nestcrm-backup.timer
  curl -fsS http://127.0.0.1:3000/api/health
  echo
  (cd / && runuser -u postgres -- psql -X -d nestcrm -c 'select count(*) as ready_offices from crm_office_pool where claimed is null')
  ;;
 *) die "Usage: sudo bash deploy/server.sh init DOMAIN | owner EMAIL | prepare | status | update | rollback";;
esac
