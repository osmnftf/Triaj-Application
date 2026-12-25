CREATE OR REPLACE FUNCTION fn_quality_score(p_spo2 NUMERIC, p_hr NUMERIC)
RETURNS NUMERIC LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p_spo2 IS NULL OR p_hr IS NULL THEN NULL
    WHEN p_spo2 BETWEEN 90 AND 100 AND p_hr BETWEEN 45 AND 120 THEN 100.0
    ELSE 50.0
  END;
$$;

CREATE OR REPLACE FUNCTION fn_reference_deviation(p_value NUMERIC, p_reference NUMERIC)
RETURNS NUMERIC LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_value IS NULL OR p_reference IS NULL OR p_reference = 0
    THEN NULL ELSE round(abs(p_value - p_reference), 2) END;
$$;

CREATE OR REPLACE PROCEDURE sp_start_session(
  p_subject_code VARCHAR, p_device_code VARCHAR, INOUT p_session_id UUID DEFAULT NULL
)
LANGUAGE plpgsql AS $$
DECLARE v_participant_id BIGINT; v_device_id BIGINT; v_consent_id BIGINT;
BEGIN
  SELECT id INTO v_participant_id FROM participant WHERE subject_code = p_subject_code;
  IF v_participant_id IS NULL THEN
    INSERT INTO participant(subject_code) VALUES (p_subject_code) RETURNING id INTO v_participant_id;
  END IF;
  SELECT id INTO v_device_id FROM device WHERE device_code = p_device_code;
  IF v_device_id IS NULL THEN
    INSERT INTO device(device_code) VALUES (p_device_code) RETURNING id INTO v_device_id;
  END IF;
  SELECT id INTO v_consent_id FROM consent
    WHERE participant_id = v_participant_id AND consent_given = TRUE
    ORDER BY consented_at DESC LIMIT 1;
  IF v_consent_id IS NULL THEN
    RAISE EXCEPTION 'Onam kaydı olmadan oturum açılamaz';
  END IF;
  INSERT INTO session(participant_id, device_id, consent_id)
    VALUES(v_participant_id, v_device_id, v_consent_id)
    RETURNING id INTO p_session_id;
END;
$$;

-- Eski 3 parametreli sürüm silinir; yoksa varsayılanlı 4 parametreli sürümle CALL belirsizleşir.
DROP PROCEDURE IF EXISTS sp_save_triage(UUID, VARCHAR, TEXT);
CREATE OR REPLACE PROCEDURE sp_save_triage(
  p_session_id UUID, p_decision VARCHAR, p_reason TEXT, p_source VARCHAR DEFAULT NULL
)
LANGUAGE plpgsql AS $$
BEGIN
  IF p_decision NOT IN ('normal','monitor','seek_care','remeasure') THEN
    RAISE EXCEPTION 'Geçersiz triyaj kararı';
  END IF;
  INSERT INTO triage_result(session_id, decision, reason, source)
    VALUES(p_session_id, p_decision, p_reason, p_source);
END;
$$;

-- Her gRPC isteği tek bir sensör türü taşıdığı için satırların çoğu tek sütun dolu;
-- bu yüzden her değer için o sütunun en son dolu olduğu satır alınır.
CREATE OR REPLACE VIEW vw_live_session AS
SELECT s.id AS session_id, p.subject_code, s.status, s.started_at,
       (SELECT max(measured_at) FROM measurement mm WHERE mm.session_id=s.id) AS measured_at,
       (SELECT heart_rate_bpm FROM measurement mm WHERE mm.session_id=s.id AND heart_rate_bpm IS NOT NULL
         ORDER BY measured_at DESC LIMIT 1) AS heart_rate_bpm,
       (SELECT spo2 FROM measurement mm WHERE mm.session_id=s.id AND spo2 IS NOT NULL
         ORDER BY measured_at DESC LIMIT 1) AS spo2,
       (SELECT temperature_c FROM measurement mm WHERE mm.session_id=s.id AND temperature_c IS NOT NULL
         ORDER BY measured_at DESC LIMIT 1) AS temperature_c
FROM session s JOIN participant p ON p.id=s.participant_id
WHERE s.status='active';

CREATE OR REPLACE VIEW vw_session_summary AS
SELECT s.id AS session_id, p.subject_code, s.started_at, s.ended_at,
       count(m.id) AS measurement_count, round(avg(m.heart_rate_bpm),2) AS avg_heart_rate,
       round(avg(m.spo2),2) AS avg_spo2
FROM session s JOIN participant p ON p.id=s.participant_id
LEFT JOIN measurement m ON m.session_id=s.id
GROUP BY s.id,p.subject_code,s.started_at,s.ended_at;

CREATE OR REPLACE VIEW vw_reference_difference AS
SELECT m.session_id, m.measured_at,
 fn_reference_deviation(m.heart_rate_bpm,r.reference_heart_rate) AS heart_rate_difference,
 fn_reference_deviation(m.spo2,r.reference_spo2) AS spo2_difference
FROM measurement m LEFT JOIN LATERAL (
 SELECT * FROM reference_measurement rr WHERE rr.session_id=m.session_id
 ORDER BY abs(extract(epoch from (rr.measured_at-m.measured_at))) LIMIT 1
) r ON TRUE;

CREATE OR REPLACE VIEW vw_triage_history AS
SELECT t.id, t.session_id, p.subject_code, t.decision, t.reason, t.created_at
FROM triage_result t JOIN session s ON s.id=t.session_id
JOIN participant p ON p.id=s.participant_id;

-- Oturum başına tek satır. gRPC her istekte tek değer yazdığı için measurement satırlarının çoğunda yalnızca
-- bir sütun dolu olur; her değer kendi son dolu satırından alınır (vw_live_session ile aynı yaklaşım).
CREATE OR REPLACE VIEW vw_analyst_masked AS
SELECT s.id AS session_id, 'MASKELI'::text AS participant,
       (SELECT max(measured_at) FROM measurement mm WHERE mm.session_id=s.id) AS measured_at,
       (SELECT heart_rate_bpm FROM measurement mm WHERE mm.session_id=s.id AND heart_rate_bpm IS NOT NULL
         ORDER BY measured_at DESC, id DESC LIMIT 1) AS heart_rate_bpm,
       (SELECT spo2 FROM measurement mm WHERE mm.session_id=s.id AND spo2 IS NOT NULL
         ORDER BY measured_at DESC, id DESC LIMIT 1) AS spo2,
       (SELECT temperature_c FROM measurement mm WHERE mm.session_id=s.id AND temperature_c IS NOT NULL
         ORDER BY measured_at DESC, id DESC LIMIT 1) AS temperature_c,
       a.quality_score, a.quality_label
FROM session s
LEFT JOIN LATERAL (
  SELECT quality_score, quality_label FROM analysis_result aa WHERE aa.session_id=s.id
  ORDER BY created_at DESC, id DESC LIMIT 1
) a ON TRUE;

DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='app_role') THEN CREATE ROLE app_role NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='analyst_role') THEN CREATE ROLE analyst_role NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='admin_role') THEN CREATE ROLE admin_role NOLOGIN; END IF;
END $$;
-- Yetkiler önce sıfırlanır, sonra verilir. Böylece dosya her çalıştırıldığında canlı veritabanı aynı
-- matrise gelir; eski bir sürümden (ör. teslim ZIP'i) kalan fazla izin silinir. Matris ve kontrolü:
-- db/grants_expected.json, npm run db:check-grants.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM app_role, analyst_role, admin_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM app_role, analyst_role, admin_role;
-- Rutinler adıyla: ALL ROUTINES pgcrypto'nun fonksiyonlarını da (gen_random_uuid) kapsar.
REVOKE ALL ON FUNCTION fn_quality_score, fn_reference_deviation FROM PUBLIC, app_role, analyst_role, admin_role;
REVOKE ALL ON PROCEDURE sp_start_session, sp_save_triage FROM PUBLIC, app_role, analyst_role, admin_role;
GRANT USAGE ON SCHEMA public TO app_role, analyst_role, admin_role;

-- Uygulama: tablolar (silme yok), BIGSERIAL sayaçları, view'lar, prosedür ve fonksiyonlar.
GRANT SELECT, INSERT, UPDATE ON participant, device, consent, session, measurement,
 reference_measurement, audio_record, analysis_result, triage_result TO app_role;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO app_role;
GRANT SELECT ON vw_live_session, vw_session_summary, vw_reference_difference, vw_triage_history,
 vw_analyst_masked TO app_role;
GRANT EXECUTE ON FUNCTION fn_quality_score, fn_reference_deviation TO app_role;
GRANT EXECUTE ON PROCEDURE sp_start_session, sp_save_triage TO app_role;

-- Analist yalnızca maskeli görünümü görür; diğer view'lar ve tablolar subject_code içerir.
GRANT SELECT ON vw_analyst_masked TO analyst_role;

GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO admin_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO admin_role;
GRANT EXECUTE ON FUNCTION fn_quality_score, fn_reference_deviation TO admin_role;
GRANT EXECUTE ON PROCEDURE sp_start_session, sp_save_triage TO admin_role;
