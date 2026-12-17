CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS participant (
  id BIGSERIAL PRIMARY KEY,
  subject_code VARCHAR(32) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS device (
  id BIGSERIAL PRIMARY KEY,
  device_code VARCHAR(64) NOT NULL UNIQUE,
  model VARCHAR(100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS consent (
  id BIGSERIAL PRIMARY KEY,
  participant_id BIGINT NOT NULL REFERENCES participant(id) ON DELETE RESTRICT,
  consent_given BOOLEAN NOT NULL CHECK (consent_given = TRUE),
  consented_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS session (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_id BIGINT NOT NULL REFERENCES participant(id) ON DELETE RESTRICT,
  device_id BIGINT REFERENCES device(id) ON DELETE SET NULL,
  consent_id BIGINT NOT NULL REFERENCES consent(id) ON DELETE RESTRICT,
  status VARCHAR(20) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','completed','cancelled')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS measurement (
  id BIGSERIAL PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES session(id) ON DELETE CASCADE,
  measured_at TIMESTAMPTZ NOT NULL,
  heart_rate_bpm NUMERIC(6,2) CHECK (heart_rate_bpm IS NULL OR heart_rate_bpm BETWEEN 20 AND 250),
  spo2 NUMERIC(5,2) CHECK (spo2 IS NULL OR spo2 BETWEEN 50 AND 100),
  temperature_c NUMERIC(5,2) CHECK (temperature_c IS NULL OR temperature_c BETWEEN 25 AND 45),
  audio_rms NUMERIC(12,6),
  motion_x NUMERIC(10,5),
  motion_y NUMERIC(10,5),
  motion_z NUMERIC(10,5)
);

CREATE TABLE IF NOT EXISTS reference_measurement (
  id BIGSERIAL PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES session(id) ON DELETE CASCADE,
  measured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reference_heart_rate NUMERIC(6,2),
  reference_spo2 NUMERIC(5,2),
  reference_temperature NUMERIC(5,2)
);

CREATE TABLE IF NOT EXISTS audio_record (
  id BIGSERIAL PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES session(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  duration_ms INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS analysis_result (
  id BIGSERIAL PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES session(id) ON DELETE CASCADE,
  quality_score NUMERIC(5,2) CHECK (quality_score BETWEEN 0 AND 100),
  quality_label VARCHAR(20) NOT NULL CHECK (quality_label IN ('good','poor','unknown')),
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS triage_result (
  id BIGSERIAL PRIMARY KEY,
  session_id UUID NOT NULL REFERENCES session(id) ON DELETE CASCADE,
  decision VARCHAR(30) NOT NULL CHECK (decision IN ('normal','monitor','seek_care','remeasure')),
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_measurement_session_time ON measurement(session_id, measured_at DESC);
CREATE INDEX IF NOT EXISTS idx_session_participant_started ON session(participant_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_triage_session_created ON triage_result(session_id, created_at DESC);


-- Triyaj kararının kaynağı (kalite kapısı / kural motoru / LLM ajanı / geçit yedeği).
-- ALTER ile eklendi: var olan veritabanlarında da npm run db:init tekrar çalıştırılınca gelir.
ALTER TABLE triage_result ADD COLUMN IF NOT EXISTS source VARCHAR(20)
  CHECK (source IS NULL OR source IN ('quality_gate','rule_engine','llm_agent','gateway_fallback'));
