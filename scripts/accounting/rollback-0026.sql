-- Only for an unsuccessful cutover before opening the new version to users.
-- Re-creating the old PK will abort if a second account already exists.
ALTER TABLE ledger_rows DROP CONSTRAINT ledger_rows_company_id_bank_connection_id_fkey;
ALTER TABLE ledger_connections DROP CONSTRAINT ledger_connections_pkey;
ALTER TABLE ledger_connections ADD PRIMARY KEY(company_id,bank);
ALTER TABLE ledger_rows ADD FOREIGN KEY(company_id,bank) REFERENCES ledger_connections(company_id,bank) ON DELETE CASCADE;
ALTER TABLE ledger_rows DROP COLUMN connection_id;
ALTER TABLE ledger_connections DROP COLUMN connection_id, DROP CONSTRAINT ledger_account_identity;
ALTER TABLE ledger_audit DROP COLUMN connection_id;
DELETE FROM schema_migrations WHERE name='0026_ledger_accounts.sql';
