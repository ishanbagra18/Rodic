-- Enable btree_gist for exclusion constraints combining equality and range overlap
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Role and RFI status enums
CREATE TYPE user_role AS ENUM ('CONTRACTOR', 'ENGINEER', 'PM', 'ADMIN');
CREATE TYPE rfi_status AS ENUM (
  'DRAFT',
  'SUBMITTED',
  'SCHEDULED',
  'INSPECTED',
  'APPROVED',
  'REJECTED',
  'PARTLY_APPROVED'
);

-- Companies
CREATE TABLE companies (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Users
CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role user_role NOT NULL,
  company_id INT REFERENCES companies(id) ON DELETE SET NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Packages (contracts, default 0+000 to 20+000)
CREATE TABLE packages (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  start_m INT NOT NULL DEFAULT 0,
  end_m INT NOT NULL DEFAULT 20000,
  contractor_company_id INT NOT NULL REFERENCES companies(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (start_m >= 0 AND start_m < end_m)
);

-- Package-engineer assignments
CREATE TABLE package_engineers (
  package_id INT NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (package_id, user_id)
);

-- Road layers (Embankment=1 ... BC=6)
CREATE TABLE layers (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  seq INT NOT NULL UNIQUE
);

-- RFI sequence counters per package + layer
CREATE TABLE rfi_sequences (
  package_id INT NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
  layer_id INT NOT NULL REFERENCES layers(id) ON DELETE CASCADE,
  last_no INT NOT NULL DEFAULT 0,
  PRIMARY KEY (package_id, layer_id)
);

-- Requests for Inspection (RFIs)
CREATE TABLE rfis (
  id SERIAL PRIMARY KEY,
  rfi_no TEXT NOT NULL,
  revision INT NOT NULL DEFAULT 0,
  package_id INT NOT NULL REFERENCES packages(id),
  layer_id INT NOT NULL REFERENCES layers(id),
  start_m INT NOT NULL,
  end_m INT NOT NULL,
  status rfi_status NOT NULL DEFAULT 'DRAFT',
  parent_rfi_id INT REFERENCES rfis(id),
  contractor_id INT NOT NULL REFERENCES users(id),
  engineer_id INT REFERENCES users(id),
  description TEXT NOT NULL,
  rejection_reason TEXT,
  inspection_notes TEXT,
  submitted_at TIMESTAMPTZ,
  scheduled_for TIMESTAMPTZ,
  scheduled_at TIMESTAMPTZ,
  inspected_at TIMESTAMPTZ,
  decided_at TIMESTAMPTZ,
  decided_by INT REFERENCES users(id),
  version INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (rfi_no, revision),
  CHECK (start_m < end_m),
  CONSTRAINT rfis_no_open_overlap EXCLUDE USING gist (
    package_id WITH =,
    layer_id WITH =,
    int4range(start_m, end_m) WITH &&
  ) WHERE (status IN ('SUBMITTED', 'SCHEDULED', 'INSPECTED'))
);

-- Single source of truth for approved stretches
CREATE TABLE approved_stretches (
  id SERIAL PRIMARY KEY,
  rfi_id INT NOT NULL REFERENCES rfis(id),
  package_id INT NOT NULL REFERENCES packages(id),
  layer_id INT NOT NULL REFERENCES layers(id),
  start_m INT NOT NULL,
  end_m INT NOT NULL,
  approved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_by INT NOT NULL REFERENCES users(id),
  CHECK (start_m < end_m),
  CONSTRAINT approved_stretches_no_overlap EXCLUDE USING gist (
    package_id WITH =,
    layer_id WITH =,
    int4range(start_m, end_m) WITH &&
  )
);

-- Monthly planned km per package + layer
CREATE TABLE monthly_plans (
  id SERIAL PRIMARY KEY,
  package_id INT NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
  layer_id INT NOT NULL REFERENCES layers(id) ON DELETE CASCADE,
  month DATE NOT NULL,
  planned_km NUMERIC(10, 3) NOT NULL CHECK (planned_km >= 0),
  UNIQUE (package_id, layer_id, month)
);

-- Immutable audit log
CREATE TABLE audit_log (
  id BIGSERIAL PRIMARY KEY,
  actor_id INT REFERENCES users(id),
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  old_value JSONB,
  new_value JSONB,
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes
CREATE INDEX idx_rfis_pkg_layer_status ON rfis (package_id, layer_id, status);
CREATE INDEX idx_rfis_range_gist ON rfis USING gist (int4range(start_m, end_m));
CREATE INDEX idx_approved_pkg_layer ON approved_stretches (package_id, layer_id);
CREATE INDEX idx_approved_range_gist ON approved_stretches USING gist (int4range(start_m, end_m));
CREATE INDEX idx_audit_entity ON audit_log (entity, entity_id, at DESC);

-- Prevent any UPDATE or DELETE on audit_log
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is immutable: % is not allowed', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_log_immutable
BEFORE UPDATE OR DELETE ON audit_log
FOR EACH ROW
EXECUTE FUNCTION prevent_audit_log_mutation();

REVOKE UPDATE, DELETE ON audit_log FROM PUBLIC;
