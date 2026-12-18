
-- İndeksli sorgu

EXPLAIN (ANALYZE, BUFFERS)
SELECT *
FROM measurement
WHERE session_id = 'ef49c50a-b35a-466e-a4df-16491d36fd62'
ORDER BY measured_at DESC
LIMIT 50;

-- İndekssiz karşılaştırma yalnızca test ortamında yapılmalıdır.
-- DROP INDEX IF EXISTS idx_measurement_session_time;

-- EXPLAIN (ANALYZE, BUFFERS)
-- SELECT *
-- FROM measurement
-- WHERE session_id = 'ef49c50a-b35a-466e-a4df-16491d36fd62'
-- ORDER BY measured_at DESC
-- LIMIT 50;

