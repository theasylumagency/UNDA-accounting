-- Run inside a transaction while the previous web process is stopped.
-- Keep the old credentials, hashed IBANs, references, answers and ledger intact.
ALTER TABLE ledger_connections ADD COLUMN connection_id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE ledger_connections ADD CONSTRAINT ledger_account_identity UNIQUE (company_id,bank,account_hash);
ALTER TABLE ledger_rows ADD COLUMN connection_id uuid;
UPDATE ledger_rows r SET connection_id=c.connection_id
 FROM ledger_connections c WHERE c.company_id=r.company_id AND c.bank=r.bank;
ALTER TABLE ledger_rows ALTER COLUMN connection_id SET NOT NULL;
ALTER TABLE ledger_rows DROP CONSTRAINT ledger_rows_company_id_bank_fkey;
ALTER TABLE ledger_connections DROP CONSTRAINT ledger_connections_pkey;
ALTER TABLE ledger_connections ADD PRIMARY KEY (company_id,bank,connection_id);
ALTER TABLE ledger_rows ADD FOREIGN KEY(company_id,bank,connection_id)
 REFERENCES ledger_connections(company_id,bank,connection_id) ON DELETE CASCADE;
CREATE INDEX ledger_connection_dates ON ledger_rows(company_id,bank,connection_id,booked);
ALTER TABLE ledger_audit ADD COLUMN connection_id uuid;
