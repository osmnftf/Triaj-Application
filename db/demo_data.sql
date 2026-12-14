INSERT INTO participant(subject_code) VALUES ('S001') ON CONFLICT DO NOTHING;
INSERT INTO device(device_code,model) VALUES ('DEV-DEMO','Simulated device') ON CONFLICT DO NOTHING;
INSERT INTO consent(participant_id,consent_given)
SELECT id,true FROM participant WHERE subject_code='S001'
AND NOT EXISTS (SELECT 1 FROM consent c WHERE c.participant_id=participant.id);
