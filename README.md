# UNDA Accounting

This repository is the Accounting module for the UNDA accounts app. It uses the existing verified Better Auth session. It does not duplicate the Social app or require another login.

## Components

- `src/app/accounting` contains the Georgian dashboard, bank forms, transaction review, issue history, dictation, payroll and VAT planning.
- `src/lib/accounting` contains the tenant checks, reconciliation and conversation rules. The browser never receives the stored credential envelope or unmasked IBAN. The user enters new credentials in the connection form over HTTPS.
- `db/migrations/0025_accounting.sql` creates companies, user memberships, app preference, connections, entries, notes and audit events. A verified login or paid Social plan alone never grants accounting access.
- `scripts/accounting` provides the bank reader and socket activation units. The web app requests an account read over a group-restricted Unix socket. Only the reader process loads the AES-256-GCM master key. Each encrypted value is bound to one company and bank. The systemd host key also needs protection. An administrator with full host control could decrypt credentials.
- `social.patch` integrates the switcher into the shell, remembers the selected service and exposes two private accounting routes through the existing web server.

## Build and verification

Use Node 24, PostgreSQL, and a clean checkout of [the pinned Social revision](https://github.com/theasylumagency/social-app/commit/0ed2ce12c03237d5a8932da608ad42912db9a718). Run from this repository.

```bash
git clone https://github.com/theasylumagency/social-app.git ../social-build
git -C ../social-build checkout --detach 0ed2ce12c03237d5a8932da608ad42912db9a718
bash apply.sh ../social-build
cd ../social-build
npm ci
npm install --no-save --package-lock=false @electric-sql/pglite@0.6.3
node --import tsx --test tests/accounting*.mts
npm run build
```

The database test runs in an empty, in-memory PostgreSQL environment. The bank tests use invented inputs and simulated responses. They never connect to a bank. No credentials are needed to run them.

## Production upgrade from the owner-only pilot

This upgrade targets the existing systemd and Nginx installation, including its verified pilot owner binding. It is not a generic installer for an empty machine. Check out and verify a specific reviewed release commit on the server before running `sudo bash deploy.sh`. The script checks the previous release, builds a separate tree with the pinned dependencies, prepares an encrypted key, tests the isolated reader without using real credentials, backs up the database, runs additive migrations, and links the previously verified owner by identity digest. It starts with no bank connections, imported entries or user answers. The owner sets the company name in the Banks tab.

After the switch it checks that login and registration respond, anonymous visits are redirected and anonymous data requests are rejected. A successful upgrade ends with `UNDA_ACCOUNTING_V2_READY`. Verify with the enrolled user and a second user. Only the first should see the switcher and be able to enter Accounting. Add a bank with a business API client limited to reading statements and balances. Never paste an API key into a terminal command, chat, ticket, or a source file.

On a failed cutover the script restores the prior app configuration. From the same pinned checkout, `sudo bash deploy.sh rollback` switches back after a successful cutover. The private previous pilot and its previous encrypted credential are retained in the root-only checkpoint solely for rollback. No account is automatically reconnected. Additive database tables and the new master credential are not destroyed on rollback. Manage encrypted backups and retention separately. Never restore a live database over newer transactions as part of a code rollback.

Once the owner has verified the live replacement, `sudo bash deploy.sh retire-pilot` in the same pinned checkout permanently removes the superseded pilot files and old key from this checkpoint. This disables pilot rollback. The command leaves the current service, current key, database backups, separately downloaded files, and bank-side authorization unchanged.

Subsequent Social deployments must include this module and its proxy routes. An unmodified Social-only deployment would omit them.

## Operational boundaries

- One GEL account per bank per company. The initial sync covers the previous full calendar month through today in Tbilisi. Opening the page refreshes eligible connections older than 90 seconds. There is also a manual refresh. No background polling while the app is closed.
- Reconnecting the same IBAN rotates the credential only after a complete successful read. Disconnecting removes the current credential and balance and keeps historical entries. Revocation at the bank is independent.
- No transfer routes or automatic signing. TBC requests only `bab_accounts`. Use a read-only BOG client. Incomplete pages, duplicate IDs and bank failures do not replace an earlier snapshot.
- Matching uses bank references and hashed reciprocal accounts, amounts, dates and direction. Ambiguous transfers need review. Categories and issue responses use deterministic Georgian rules, explicit user decisions and optional counterparty rules. They are not evidence of a tax filing. Payroll and reverse VAT are planning tools. There is no RS.ge submission, payment or declaration lookup.
- Voice uses browser speech recognition when available. After consent, the browser may send audio to its speech provider. The transcript is editable before submission. The app does not send raw audio to the ledger.
- Production bank permissions, institution-specific data formats and Georgian speech support have to be checked with authorized accounts and devices. No live data belongs in this repository.

[Bank of Georgia Business API](https://api.bog.ge/docs/en/bonline/introduction) · [TBC Business API](https://developers.tbcbank.ge/docs/bis-authentication)
