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

## Production upgrade from v2

This checkout upgrades the combined app from commit `d01bf1e95ef31c4aee5290452426a7fd0c000c75`. Only run `sudo bash deploy.sh` from a clean, pinned checkout. The previous release must already be serving the app. The installer validates existing services, prepares a separate build, tests simulated bank data, checks the database backup and performs a short cutover. Migration 0026 assigns each existing account its own identifier without changing its encrypted credentials, transaction references, or notes. A failed cutover attempts automatic rollback. The old single-account schema cannot represent multiple accounts at one bank. The migration reversal deliberately fails if there are already multiple accounts. Do not use the previous installer after the upgrade.

A successful upgrade ends with `UNDA_ACCOUNTING_V21_READY`. Reload any older tabs before using the account picker. No credentials are needed during deployment. Keep all access keys and statement data outside this repository.

### Bank of Georgia

The APISecretKey client uses the assigned employee's bank-side API rights. Check statement and balance permissions on each selected GEL account. Transfer or signature rights are unnecessary. After the first successful link the owner may explicitly select that same client for another IBAN. Each link is stored separately. A credential change, removal or rotation in UNDA acts on the selected link. Revoking a shared client at the bank can affect every related link.

Imports compare complete normalized IBANs. GEL annotations are accepted only next to a full matching IBAN. A different IBAN (BG-01), a currency conflict (BG-02), a missing number (BG-03), masking (BG-04), local-only numbers (BG-05) and unknown shapes (BG-06) stop the import. Share only the diagnostic code when reporting a failure. The broker does not forward raw response bodies.

Subsequent Social deployments must include this module and its proxy routes. An unmodified Social-only deployment would omit them.

## Operational boundaries

- Multiple GEL accounts per bank per company are supported. The initial sync covers the previous full calendar month through today in Tbilisi. Opening the page refreshes eligible connections older than 90 seconds. There is also a manual refresh. No background polling while the app is closed.
- Use the existing account card to rotate its credential only after a complete successful read. Disconnecting removes the current credential and balance and keeps historical entries. Revocation at the bank is independent.
- No transfer routes or automatic signing. TBC requests only `bab_accounts`. Use a read-only BOG client. Incomplete pages, duplicate IDs and bank failures do not replace an earlier snapshot.
- Matching uses bank references and hashed reciprocal accounts, amounts, dates and direction. Ambiguous transfers need review. Categories and issue responses use deterministic Georgian rules, explicit user decisions and optional counterparty rules. They are not evidence of a tax filing. Payroll and reverse VAT are planning tools. There is no RS.ge submission, payment or declaration lookup.
- Voice uses browser speech recognition when available. After consent, the browser may send audio to its speech provider. The transcript is editable before submission. The app does not send raw audio to the ledger.
- Production bank permissions, institution-specific data formats and Georgian speech support have to be checked with authorized accounts and devices. No live data belongs in this repository.

[Bank of Georgia Business API](https://api.bog.ge/docs/en/bonline/introduction) · [TBC Business API](https://developers.tbcbank.ge/docs/bis-authentication)
