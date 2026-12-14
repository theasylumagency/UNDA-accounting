#!/bin/bash
# Apply the module to the pinned, clean Social sources for one combined Next.js build.
set -Eeuo pipefail
base=$(realpath "$1")
src=$(cd "$(dirname "$0")" && pwd)
[[ -f "$base/scripts/auth/accounts.conf" && ! -e "$base/src/app/accounting" ]]
cd "$base"
git apply --no-index --check "$src/social.patch"
git apply --no-index "$src/social.patch"
for path in src/app/accounting src/lib/accounting scripts/accounting;do
  mkdir -p "$path"
  cp -R "$src/$path/." "$path/"
done
cp "$src"/db/migrations/{0025_accounting,0026_ledger_accounts}.sql db/migrations/
cp "$src"/tests/accounting*.mts tests/
