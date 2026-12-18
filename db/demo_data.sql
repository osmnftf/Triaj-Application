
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

INSERT INTO session(
    id,
    participant_id,
    device_id,
    consent_id,
    status,
    started_at
)
SELECT
    gen_random_uuid(),
    p.id,
    d.id,
    c.id,
    'completed',
    NOW()
FROM participant p
CROSS JOIN device d
JOIN consent c ON c.participant_id = p.id
WHERE p.subject_code = 'S001'
AND d.device_code = 'DEV-DEMO'
AND NOT EXISTS (
    SELECT 1 FROM session s
    WHERE s.participant_id = p.id
);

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
FROM session s
JOIN participant p ON p.id = s.participant_id
WHERE p.subject_code = 'S001'
AND NOT EXISTS (
    SELECT 1 FROM measurement m
    WHERE m.session_id = s.id
);
