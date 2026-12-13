-- Idempotent migration consolidating all runtime-added columns and tables.
-- Replaces legacy SQLite-era runtime CREATE/ALTER TABLE calls in hot API routes.

ALTER TABLE deals ADD COLUMN IF NOT EXISTS bank text NOT NULL DEFAULT '';
ALTER TABLE deals ADD COLUMN IF NOT EXISTS application_group_id text NOT NULL DEFAULT '';
ALTER TABLE deals ADD COLUMN IF NOT EXISTS consent_at text NOT NULL DEFAULT '';
ALTER TABLE deals ADD COLUMN IF NOT EXISTS owner_email text NOT NULL DEFAULT '';
ALTER TABLE deals ADD COLUMN IF NOT EXISTS term_months integer NOT NULL DEFAULT 0;
ALTER TABLE deals ADD COLUMN IF NOT EXISTS contact_channel text NOT NULL DEFAULT '';
ALTER TABLE deals ADD COLUMN IF NOT EXISTS contact_value text NOT NULL DEFAULT '';
ALTER TABLE deals ADD COLUMN IF NOT EXISTS comment text NOT NULL DEFAULT '';
ALTER TABLE deals ADD COLUMN IF NOT EXISTS attached_package text NOT NULL DEFAULT '';
ALTER TABLE deals ADD COLUMN IF NOT EXISTS company_inn text NOT NULL DEFAULT '';
ALTER TABLE deals ADD COLUMN IF NOT EXISTS dossier_id text NOT NULL DEFAULT '';

ALTER TABLE analyses ADD COLUMN IF NOT EXISTS owner_email text NOT NULL DEFAULT '';
ALTER TABLE client_documents ADD COLUMN IF NOT EXISTS owner_email text NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS deals_owner_email_idx ON deals (owner_email, updated_at);
CREATE INDEX IF NOT EXISTS deals_dossier_id_idx ON deals (dossier_id);
CREATE INDEX IF NOT EXISTS analyses_created_idx ON analyses (created_at);
CREATE INDEX IF NOT EXISTS deals_status_idx ON deals (status, updated_at);
