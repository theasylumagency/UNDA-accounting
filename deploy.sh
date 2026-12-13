#!/bin/bash
# Combined release from the verified pilot and a clean, versioned Accounting checkout.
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
old=/srv/unda/releases/0ed2ce12c032
release=/srv/unda/releases/${rev:0:12}
units=/etc/systemd/system
vault=/etc/unda-bank-v2
broker=/opt/unda-bank-v2
name=unda-accounts
previous=/opt/unda-ledger
backup=/var/backups/unda-ledger-${rev:0:12}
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
restore(){
 set +e
 echo "UNDA_RESTORING"
 if [[ -d "$backup/pilot" && ! -e "$previous" ]]; then mv -T "$backup/pilot" "$previous" || return 1; fi
 if [[ -e "$backup/key.cred" && ! -e /etc/unda-tbc/account.cred ]];then
   install -m 0600 "$backup/key.cred" /etc/unda-tbc/account.cred || return 1
 fi
 install -m 0644 "$backup/unit" "$unit" || return 1
 install -m 0644 "$backup/site" "$site" || return 1
 systemctl daemon-reload || return 1
 systemctl enable --now unda-ledger-feed.socket unda-ledger-web.socket || return 1
 systemctl restart "$name" || return 1
 nginx -t && systemctl reload nginx || return 1
 check_http /login 200 && check_http /accounting/ 303 || return 1
 systemctl disable --now unda-bank-v2.socket >/dev/null 2>&1
 systemctl stop unda-bank-v2.service >/dev/null 2>&1
 echo "UNDA_PREVIOUS_VERSION_RESTORED"
}
current=$(systemctl show --value -p WorkingDirectory "$name")
case ${1:-deploy} in
 deploy|rollback|retire-pilot) ;;
 *) stop 'expected deploy, rollback or retire-pilot' ;;
esac
if [[ ${1:-} == retire-pilot ]];then
 [[ $current == "$release" && -f "$backup/complete" && $(stat -c '%U:%a' "$backup") == root:700 ]] || stop 'not current'
 [[ ! -e "$previous" && ! -e /etc/unda-tbc/account.cred ]] || stop 'unexpected active pilot'
 cmp -s "$site" "$release/scripts/auth/accounts.conf" || stop 'nginx changed'
 check_http /login 200
 check_http /accounting 307
 cd "$release"
 runapp node scripts/accounting/probe.mjs
 # Explicit post-verification cleanup. Never remove a database backup or a current credential.
 [[ ! -L "$backup/pilot" ]] || stop 'unexpected checkpoint'
 touch "$backup/retired"
 for file in index.html owner service.py Noto-license.txt previous.conf; do
   rm -f -- "$backup/pilot/$file"
 done
 rm -f -- "$backup/key.cred"
 if [[ -d "$backup/pilot" ]]; then rmdir "$backup/pilot"; fi
 echo "UNDA_PILOT_RETIRED"
 exit
fi
if [[ ${1:-} == rollback ]];then
 [[ ! -e "$backup/retired" && -d "$backup/pilot" ]] || stop 'pilot not available'
 [[ -d "$backup" && $current == "$release" && -f "$backup/complete" ]] || stop 'not the current release'
 cmp -s "$site" "$release/scripts/auth/accounts.conf" || stop 'nginx changed'
 restore || stop 'check old services'
 exit
fi
if [[ $current == "$release" && -f "$backup/complete" ]];then
 cd "$release"
 check_http /login 200; check_http /accounting 307; runapp node scripts/accounting/probe.mjs
 echo "UNDA_ACCOUNTING_V2_READY ${rev:0:12}"
 exit
fi
[[ $current == "$old" && -f "$old/package-lock.json" && -d "$old/node_modules" ]] || stop 'check base release'
[[ -f "$site" && ! -L "$site" && -f "$unit" && ! -L "$unit" ]] || stop 'check configuration'
[[ $(sha256sum "$site"|cut -d' ' -f1) == 7fb93ace559f157b6209b411b8af4c8a86bff28d4b3d489090fd8f342c6929b7 ]] || stop 'prior nginx configuration differs'
[[ $(stat -c '%U:%a' "$previous/owner") == root:640 ]] && grep -Eq '^[a-f0-9]{64}$' "$previous/owner" || stop 'check pilot identity'
[[ -s /srv/unda/app/.env.local && -f /etc/unda-accounts.env && -f /etc/unda-flitt-test.env ]] || stop 'check accounts environment'
sed "s|RELEASE|$old|g" "$old/scripts/auth/unda-accounts.service" | cmp -s - "$unit" || stop 'prior application service differs'
systemctl is-active --quiet "$name"
systemctl is-active --quiet unda-ledger-web.socket
nginx -t
check_http /login 200
check_http /accounting/ 303
if [[ -d "$backup" ]];then
 mv -T "$backup" "$backup.previous.$(date +%s)"
fi
install -d -m 0700 "$backup"
cp -a "$site" "$backup/site"
cp -a "$unit" "$backup/unit"
echo "UNDA_ACCOUNTING_BUILD ${rev:0:12}"
# Use exactly the previously deployed lockfile and dependency tree. No package lifecycle hook runs as root.
if [[ ! -d "$release" ]];then
 tmp=$(mktemp -d /srv/unda/releases/accounting.XXXXXXXX)
 module=$(mktemp -d /var/tmp/unda-accounting.XXXXXXXX)
 srcgit archive "$rev" | tar -xf - -C "$module"
 tar -C "$old" --exclude='./.next' --exclude='./.env*' --exclude='./.git' -cf - . | tar -C "$tmp" -xf -
 bash "$module/apply.sh" "$tmp"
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
 mv -T "$tmp" "$release"
else
 [[ -f "$release/.next/BUILD_ID" ]] || stop 'check staged version'
fi
cd "$release"
# No credentials in argv, database dump logs, release source or environment.
install -d -m 0700 "$vault"
if [[ ! -e "$vault/master.cred" ]];then
 tmpkey=$(mktemp "$vault/master-XXXXXXXX")
 head -c 32 /dev/urandom | systemd-creds --name=unda-accounting --with-key=host encrypt - - >"$tmpkey"
 test -s "$tmpkey"
 mv -T "$tmpkey" "$vault/master.cred"
fi
[[ ! -L "$vault/master.cred" && $(stat -c '%U:%a' "$vault/master.cred") == root:600 ]] || stop 'master credential unavailable'
install -d -m 0755 "$broker"
install -m 0644 scripts/accounting/{broker,reader}.mjs "$broker/"
for ext in service socket; do install -m 0644 "scripts/accounting/bank.$ext" "$units/unda-bank-v2.$ext";done
systemctl daemon-reload
systemctl enable --now unda-bank-v2.socket
runapp node scripts/accounting/probe.mjs
echo "UNDA_ACCOUNTING_CHECKPOINT $backup"
runapp pg_dump -Fc -d unda >"$backup/before.dump"
pg_restore -l "$backup/before.dump" >"$backup/manifest"
grep -q 'TABLE .*auth_user' "$backup/manifest" || stop 'backup'
find "$release/db/migrations" -name '*.sql' -printf '%f\n' | LC_ALL=C sort >"$backup/expected"
runapp psql -X -qAt -v ON_ERROR_STOP=1 -d unda -c 'SELECT name FROM schema_migrations ORDER BY name' >"$backup/applied"
if ! cmp -s "$backup/expected" "$backup/applied"; then
 grep -v '^0025_accounting.sql$' "$backup/expected" | cmp -s - "$backup/applied" || stop 'check previous migrations'
 runapp psql -X -v ON_ERROR_STOP=1 -d unda --single-transaction -c "SET LOCAL lock_timeout='5s'" -f db/migrations/0025_accounting.sql -c "INSERT INTO schema_migrations(name) VALUES ('0025_accounting.sql')"
fi
runapp psql -X -qAt -v ON_ERROR_STOP=1 -d unda -c 'SELECT name FROM schema_migrations ORDER BY name' | cmp - "$backup/expected"
runapp node --env-file=/srv/unda/app/.env.local scripts/accounting/enrol.mjs --apply <"$previous/owner"
sed "s|RELEASE|$release|g" scripts/auth/unda-accounts.service >"$backup/new-unit"
rollback_on_failure(){
 local status=$?
 trap - ERR INT TERM
 restore || echo "UNDA_RESTORE_REQUIRES_CHECK"
 exit "${status:-1}"
}
trap rollback_on_failure ERR INT TERM
install -m 0644 "$backup/new-unit" "$unit"
install -m 0644 scripts/auth/accounts.conf "$site"
nginx -t
systemctl daemon-reload
systemctl restart "$name"
check_http /login 200
systemctl reload nginx
check_http /login 200
check_http /register 200
check_http /accounting 307
code=$(curl -q -s --resolve app.unda.pro:443:127.0.0.1 --noproxy '*' --max-time 10 -H 'Origin: https://app.unda.pro' -H 'Content-Type: application/json' -H 'X-UNDA: accounting' -d '{"op":"view"}' -o /dev/null -w '%{http_code}' https://app.unda.pro/accounting/action)
[[ $code == 401 ]]
systemctl disable --now unda-ledger-web.socket unda-ledger-feed.socket
systemctl stop unda-ledger-web.service
# Move the old, personalized files and credential out of the active system. Rollback only.
mv -T "$previous" "$backup/pilot"
if [[ -f /etc/unda-tbc/account.cred ]]; then
 mv -T /etc/unda-tbc/account.cred "$backup/key.cred"
fi
touch "$backup/complete"
trap - ERR INT TERM
echo "UNDA_ACCOUNTING_V2_READY ${rev:0:12}"
