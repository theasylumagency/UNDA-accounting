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

## Production upgrade from v2.5

This release upgrades commit `7c853b6b36249e16bb3e7db95c4cb9130052e841`. Run `sudo bash deploy.sh` only from the pinned checkout on that installation. The installer checks the current service, stages the build, runs simulated tests and keeps the old unit and reader for automatic rollback. There is no schema or master key change. The final marker is `UNDA_ACCOUNTING_V26_READY`. Reload an existing tab to use the new form.

The reader reserves each BOG GEL statement for 65 seconds, including unsuccessful initial imports. A longer provider Retry-After extends this deadline. The first-link guard is held in the isolated reader's memory, keyed by company-scoped account digest. It is shared by all tabs and resets if the reader restarts. Existing connections also keep their refresh deadline in the database. Pagination completes within a reservation. The form counts down and clears the secret. No automatic resubmission occurs.

### Bank of Georgia

The APISecretKey client uses the assigned employee's bank-side API rights. Check statement and balance permissions on each selected GEL account. Transfer or signature rights are unnecessary. After the first successful link the owner may explicitly select that same client for another IBAN. Each link is stored separately. A credential change, removal or rotation in UNDA acts on the selected link. Revoking a shared client at the bank can affect every related link.

The [statement endpoint](https://api.bog.ge/docs/bonline/statement/statementV2) distinguishes an entry account, a sender and a beneficiary. The docs do not guarantee that an alternate posting IBAN is a counterparty. The reader always requests the original verified IBAN and GEL. It never follows a returned identifier to a different account.

If an entry has a different full IBAN, the reader fetches one [statement summary](https://api.bog.ge/docs/bonline/statement/summaryV2) for the same account and period after all pages. The original account must match the summary, and the currency, period, total credit and debit, daily sums and daily counts must agree. Every differing entry must also name the selected account in the correct direction (debit sender or credit beneficiary) and exactly identify the differing IBAN as the other party. No partial imports or inferred aliases are permitted. If uncertain, contact the bank to confirm their mapping. Do not override the check based on matching sums alone.

BOG describes `GlobalSummary.AccountNumber` as a string and gives no format guarantee. For this field alone, a verified BOG request can also match the complete [16-digit bank-assigned identifier](https://nbg.gov.ge/en/payment-system/iban/validator) with or without the BG bank code. Every digit, including each leading zero, must match. A supplied GE checksum or bank code must match too. A partial number, a JSON numeric value, a different full IBAN or an unidentified string cannot establish identity. These are defensive input rules. The provider's live representation must be confirmed on an authorized read.

Reconciliation failures indicate a different full summary IBAN (BG-11), missing summary fields (BG-12), currency (BG-13), dates (BG-14), totals (BG-15), daily reconciliation (BG-16) or ambiguous parties (BG-17). Further codes identify an invalid checksum (BG-18), conflicting domestic identifier (BG-19), masked value (BG-20), numeric code (BG-21), unexpected format (BG-22), abbreviated digits (BG-23), unknown text around the requested IBAN (BG-24) or an alternative IBAN matching a differing posting (BG-25). In v2.3 BG-11 covered all summary account mismatches.

The first suffix describes the differing entries. P is an exact pair, I an invalid checksum, R a reversed side, O only the selected side matches, X a different own-side account, C only the opposite side matches, N insufficient information and M multiple patterns. Only a P result can pass all checks. When multiple checks fail, the optional second suffix lists additional failures for currency (C), period (P), totals (T) or daily data (D). A missing posting account (BG-03), masked value (BG-04), local number (BG-05), unrecognized format (BG-06) or currency conflict (BG-02) stops the import. Share only the diagnostic code. No raw response data is needed.

The reader accepts known IBAN, GEL and Georgian lari labels around the exact requested IBAN. In v2.6 an explicit GEL label immediately after the complete requested IBAN may also be followed by the [GEL numeric currency code 981](https://matsne.gov.ge/ka/document/download/1445196/30/ge/pdf#page=75) in paired brackets. A different bracketed number produces BG-26. This is a recognition rule, not a claim about BOG's live field format. The diagnostic AEXGUNU alone cannot distinguish these values. The separate currency field, parties, daily counts, daily amounts and total amounts must still agree.

The [summary](https://api.bog.ge/docs/bonline/statement/summaryV2) reports its period separately from the first and last transactions. A bare date or unzoned timestamp is local to Georgia. An explicit UTC offset is converted to Tbilisi time for the entry, daily summary and reporting period. The start must match. When a request ending today returns a summary through yesterday, the reader can certify only that shorter interval. Every posting and every daily record must fall within it. It never truncates the response to force a match. Any other date discrepancy still stops the read.

The database distinguishes the requested date from the covered date, checks for a Tbilisi day change before writing, and replaces rows only inside the covered period. An existing entry outside that interval cannot be moved by a colliding reference. The dashboard shows the statement cutoff separately from the available balance timestamp. No separate current-day activity feed is mixed into this ledger.

Two optional diagnostic groups describe the failed comparisons without returning bank values.

- `A` describes the annotation on the left and right of the requested IBAN, separated by `X`. E means empty, G a GEL token, F a possible foreign currency, N digits, L Latin letters, K Georgian letters, S separators, U other characters and B another IBAN. Repeated identical categories collapse. Each side is limited to six categories. These labels help diagnose unexpected formatting and cannot grant a match.
- `D` describes the start and end of the period. Each is M when matched, P or N when one day earlier or later, B or A for a larger difference, T at an activity boundary, U if absent, Z for the default date or F for invalid format. The third letter indicates whether transaction bounds match the request (R), actual entries (T) or neither (U). The fourth describes the examined daily dates (C for every date, B for both endpoints, S otherwise). For a daily reconciliation failure the examined dates may be incomplete.

Subsequent Social deployments must include this module and its proxy routes. An unmodified Social-only deployment would omit them.

## Operational boundaries

- Multiple GEL accounts per bank per company are supported. The initial sync requests the previous full calendar month through today in Tbilisi. The confirmed BOG period can end yesterday. Opening the page refreshes eligible connections older than 90 seconds. There is also a manual refresh. No background polling while the app is closed.
- Use the existing account card to rotate its credential only after a complete successful read. Disconnecting removes the current credential and balance and keeps historical entries. Revocation at the bank is independent.
- No transfer routes or automatic signing. TBC requests only `bab_accounts`. Use a read-only BOG client. Incomplete pages, duplicate IDs and bank failures do not replace an earlier snapshot.
- Matching uses bank references and hashed reciprocal accounts, amounts, dates and direction. Ambiguous transfers need review. Categories and issue responses use deterministic Georgian rules, explicit user decisions and optional counterparty rules. They are not evidence of a tax filing. Payroll and reverse VAT are planning tools. There is no RS.ge submission, payment or declaration lookup.
- Voice uses browser speech recognition when available. After consent, the browser may send audio to its speech provider. The transcript is editable before submission. The app does not send raw audio to the ledger.
- Production bank permissions, institution-specific data formats and Georgian speech support have to be checked with authorized accounts and devices. No live data belongs in this repository.

[Bank of Georgia Business API](https://api.bog.ge/docs/en/bonline/introduction) · [TBC Business API](https://developers.tbcbank.ge/docs/bis-authentication)
