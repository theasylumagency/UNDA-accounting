#!/bin/bash
# Upgrade an existing UNDA Accounting v2 deployment. No bank login, bank HTTP calls or key rotation.
set -Eeuo pipefail
umask 077
export PATH=/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin
stop(){ echo "UNDA_STOP $*" >&2; exit 1; }
[[ $EUID == 0 && -n ${SUDO_USER:-} && $SUDO_USER != root ]] || stop 'use sudo bash deploy.sh'
cd "$(dirname "$0")"
repo=$PWD
srcgit(){ sudo -Hu "$SUDO_USER" git -C "$repo" "$@"; }
runapp(){ sudo -Hu unda env PATH="$PATH" NEXT_TELEMETRY_DISABLED=1 "$@"; }
rev=$(srcgit rev-parse --verify HEAD)
[[ $rev =~ ^[a-f0-9]{40}$ && -z $(srcgit status --porcelain --untracked-files=all) ]] || stop 'use a clean checkout'
exec 9>/run/lock/unda-public.lock
flock -n 9 || stop 'another deployment is running'
site=/etc/nginx/sites-enabled/unda-sandbox
unit=/etc/systemd/system/unda-accounts.service
old=/srv/unda/releases/d01bf1e95ef3
release=/srv/unda/releases/${rev:0:12}
units=/etc/systemd/system
vault=/etc/unda-bank-v2
broker=/opt/unda-bank-v2
name=unda-accounts
check_http(){
 local path=$1 expected=$2 code
 for _ in {1..15}; do
    code=$(curl -q -s --noproxy '*' --max-time 7 --resolve app.unda.pro:443:127.0.0.1 -o /dev/null -w '%{http_code}' "https://app.unda.pro$path") || code=000
    [[ $code == "$expected" ]] && return 0
    sleep 1
 done
 echo "HTTP check failed ($code) $path" >&2
 return 1
}

[[ $# == 0 ]] || stop 'no extra arguments expected'
sql(){ runapp psql -X -w -qAt -v ON_ERROR_STOP=1 -d unda "$@"; }
check_live(){
 check_http /login 200 || return 1
 check_http /accounting 307 || return 1
 local code
 code=$(curl -q -s --resolve app.unda.pro:443:127.0.0.1 --noproxy '*' --max-time 10 -H 'Origin: https://app.unda.pro' -H 'Content-Type: application/json' -H 'X-UNDA: accounting' -d '{"op":"view"}' -o /dev/null -w '%{http_code}' https://app.unda.pro/accounting/action) || return 1
 [[ $code == 401 ]] || return 1
 runapp node scripts/accounting/probe.mjs || return 1
}
current=$(systemctl show --value -p WorkingDirectory "$name")
if [[ "$current" == "$release" ]];then
 cd "$release"
 check_live
 [[ $(sql -c "SELECT count(*) FROM schema_migrations WHERE name='0026_ledger_accounts.sql'") == 1 ]]
 echo "UNDA_ACCOUNTING_V21_READY ${rev:0:12}"
 exit
fi
[[ "$current" == "$old" && -d "$old/node_modules" && ! -e "$release" ]] || stop 'check current release'
[[ -f "$unit" && ! -L "$unit" && -s "$vault/master.cred" ]] || stop 'check installation'
cd "$old"
cmp -s scripts/auth/accounts.conf "$site" || stop 'proxy settings changed'
sed "s|RELEASE|$old|g" scripts/auth/unda-accounts.service | cmp -s - "$unit" || stop 'application service changed'
cmp -s scripts/accounting/reader.mjs "$broker/reader.mjs" || stop 'reader changed'
cmp -s scripts/accounting/broker.mjs "$broker/broker.mjs" || stop 'broker changed'
systemctl is-active --quiet "$name"
systemctl is-active --quiet unda-bank-v2.socket
check_live
backup=$(mktemp -d /var/backups/unda-accounting-XXXXXXXX)
echo "UNDA_CHECKPOINT $backup"
cp -a "$unit" "$backup/unit"
cp -a "$broker/reader.mjs" "$backup/reader.mjs"
find db/migrations -name '*.sql' -printf '%f\n' | LC_ALL=C sort >"$backup/expected"
sql -c "SELECT name FROM schema_migrations ORDER BY name" | cmp -s - "$backup/expected" || stop 'unexpected migrations'
echo "UNDA_BUILD ${rev:0:12}"
tmp=$(mktemp -d /srv/unda/releases/build.XXXXXXXX)
module=$(mktemp -d /var/tmp/unda-module.XXXXXXXX)
srcgit archive "$rev" | tar -xf - -C "$module"
cmp -s "$module/scripts/accounting/broker.mjs" "$broker/broker.mjs" || stop 'unexpected broker upgrade'
cmp -s "$module/db/migrations/0025_accounting.sql" db/migrations/0025_accounting.sql || stop 'unexpected base schema'
tar -C "$old" --exclude='./.next' --exclude='./.env*' --exclude='./.git' --exclude='./*.tsbuildinfo' -cf - . | tar -C "$tmp" -xf -
for dir in src/app/accounting src/lib/accounting scripts/accounting; do cp -R "$module/$dir/." "$tmp/$dir/"; done
cp "$module"/tests/accounting*.mts "$tmp/tests/"
cp "$module/db/migrations/0026_ledger_accounts.sql" "$tmp/db/migrations/"
chown -R unda:unda "$tmp"
(
 cd "$tmp"
 runapp node --import tsx --test tests/accounting.test.mts
 runapp npm run build
 runapp mkdir -p .next/cache
)
chown -R root:unda "$tmp"
chmod -R g+rX,go-w "$tmp"
chown -R unda:unda "$tmp/.next/cache"
# Install only the root-staged, versioned scripts into the isolated reader.
cmp "$tmp/scripts/accounting/reader.mjs" "$module/scripts/accounting/reader.mjs"
cmp "$tmp/db/migrations/0026_ledger_accounts.sql" "$module/db/migrations/0026_ledger_accounts.sql"
sed "s|RELEASE|$release|g" scripts/auth/unda-accounts.service >"$backup/new-unit"
runapp pg_dump -Fc -d unda >"$backup/before.dump"
pg_restore -l "$backup/before.dump" >"$backup/manifest"
for tbl in ledger_rows ledger_connections ledger_notes; do grep -q "TABLE DATA .* $tbl " "$backup/manifest" || stop 'check backup'; done
migration=0026_ledger_accounts.sql
# This recovery path never restores an old database on top of live data.
restore(){
 cd "$old" || return 1
 systemctl stop "$name" || return 1
 local done
 done=$(sql -c "SELECT count(*) FROM schema_migrations WHERE name='$migration'") || return 1
 if [[ "$done" == 1 ]];then
   sql --single-transaction -c "SET LOCAL lock_timeout='10s'" -f "$release/scripts/accounting/rollback-0026.sql" || return 1
 fi
 install -m 0644 "$backup/unit" "$unit" || return 1
 install -m 0644 "$backup/reader.mjs" "$broker/reader.mjs" || return 1
 systemctl daemon-reload || return 1
 systemctl restart unda-bank-v2.service || return 1
 systemctl start "$name" || return 1
 check_live || return 1
 echo UNDA_ACCOUNTING_V2_RESTORED
}
undo(){
 trap - ERR INT TERM
 set +e
 echo UNDA_RESTORING
 if restore; then
  mv -T "$release" "$release.failed.$(date +%s)"
 else
  echo UNDA_CHECK_SERVICES
 fi
 exit 1
}
mv -T "$tmp" "$release"
cd "$release"
trap undo ERR INT TERM
systemctl stop "$name"
sql --single-transaction -c "SET LOCAL lock_timeout='8s'" -f "db/migrations/$migration" -c "INSERT INTO schema_migrations(name) VALUES ('$migration')"
sql -c "SELECT connection_id FROM ledger_connections LIMIT 0; SELECT connection_id FROM ledger_rows LIMIT 0"
install -m 0644 "$module/scripts/accounting/reader.mjs" "$broker/reader.mjs"
systemctl restart unda-bank-v2.service
runapp node scripts/accounting/probe.mjs
install -m 0644 "$backup/new-unit" "$unit"
systemctl daemon-reload
systemctl start "$name"
check_live
trap - ERR INT TERM
echo "UNDA_ACCOUNTING_V21_READY ${rev:0:12}"
