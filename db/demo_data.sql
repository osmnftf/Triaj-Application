INSERT INTO participant(subject_code)
VALUES ('S001')
ON CONFLICT DO NOTHING;

INSERT INTO device(device_code, model)
VALUES ('DEV-DEMO', 'Simulated device')
ON CONFLICT DO NOTHING;

INSERT INTO consent(participant_id, consent_given)
SELECT p.id, true
FROM participant p
WHERE p.subject_code = 'S001'
AND NOT EXISTS (
    SELECT 1 FROM consent c
    WHERE c.participant_id = p.id
);

-- Yalnızca bu çalıştırmada oluşturulan demo oturumuna örnek ölçüm yaz.
WITH demo_session AS (
    INSERT INTO session(participant_id, device_id, consent_id, status, ended_at)
    SELECT p.id, d.id, c.id, 'completed', now()
    FROM participant p
    JOIN consent c ON c.participant_id = p.id AND c.consent_given
    JOIN device d ON d.device_code = 'DEV-DEMO'
    WHERE p.subject_code = 'S001'
      AND NOT EXISTS (SELECT 1 FROM session s WHERE s.participant_id = p.id)
    ORDER BY c.consented_at DESC, c.id DESC
    LIMIT 1
    RETURNING id
)

INSERT INTO measurement(
    session_id,
    measured_at,
    heart_rate_bpm,
    spo2,
    temperature_c,
    audio_rms,
    motion_x,
    motion_y
)
SELECT
    s.id,
    NOW(),
    75,
    98,
    36.7,
    0.12,
    0.03,
    0.02
FROM demo_session s;
