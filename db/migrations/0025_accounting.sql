-- Identity belongs to Better Auth. A Social subscription never grants ledger access.
CREATE TABLE ledger_companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL DEFAULT '' CHECK(length(title)<=100),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ledger_members (
  company_id uuid REFERENCES ledger_companies ON DELETE CASCADE,
  user_id text REFERENCES auth_user(id) ON DELETE CASCADE,
  role text NOT NULL CHECK(role IN ('owner','reviewer')),
  verified_identity text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  PRIMARY KEY(company_id,user_id)
);
CREATE INDEX ledger_members_by_user ON ledger_members(user_id,company_id);
CREATE TABLE app_preferences (
  user_id text PRIMARY KEY REFERENCES auth_user(id) ON DELETE CASCADE,
  last_service text NOT NULL CHECK(last_service IN ('social','accounting')),
  company_id uuid REFERENCES ledger_companies ON DELETE SET NULL
);
CREATE TABLE ledger_connections (
  company_id uuid REFERENCES ledger_companies ON DELETE CASCADE,
  bank text NOT NULL CHECK(bank IN ('TBC','BOG')),
  account_hash text NOT NULL, tail char(4) NOT NULL,
  sealed text, available bigint, synced_at timestamptz,
  date_from date NOT NULL, date_to date NOT NULL,
  error_code text, retry_at timestamptz,
  PRIMARY KEY(company_id,bank)
);
CREATE TABLE ledger_rows (
  company_id uuid, bank text, ref text NOT NULL, booked date NOT NULL,
  amount bigint NOT NULL CHECK(amount<>0), authorized boolean NOT NULL,
  memo text NOT NULL, partner text NOT NULL, other_hash text NOT NULL,
  kind integer, foreign_hint boolean NOT NULL, fingerprint text NOT NULL,
  present boolean NOT NULL DEFAULT true,
  PRIMARY KEY(company_id,bank,ref),
  FOREIGN KEY(company_id,bank) REFERENCES ledger_connections ON DELETE CASCADE
);
CREATE INDEX ledger_dates ON ledger_rows(company_id,booked DESC);
CREATE TABLE ledger_notes (
  company_id uuid REFERENCES ledger_companies ON DELETE CASCADE,
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  case_key text NOT NULL, fingerprint text NOT NULL, author text REFERENCES auth_user(id) ON DELETE SET NULL,
  answer text NOT NULL, response text NOT NULL, decision jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ledger_notes_by_case ON ledger_notes(company_id,case_key,id);
CREATE TABLE ledger_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  company_id uuid REFERENCES ledger_companies ON DELETE CASCADE,
  actor text REFERENCES auth_user(id) ON DELETE SET NULL,
  event text NOT NULL, bank text, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
