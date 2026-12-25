-- Aynı oturumdaki son 50 ölçümün sorgu planını karşılaştır.
BEGIN;
EXPLAIN (ANALYZE, BUFFERS)
SELECT *
FROM measurement
WHERE session_id = (SELECT session_id FROM measurement ORDER BY id DESC LIMIT 1)
ORDER BY measured_at DESC
LIMIT 50;

-- İndeksi silmeden, yalnızca bu işlem için sıralı tarama kullan.
SET LOCAL enable_indexscan = off;
SET LOCAL enable_indexonlyscan = off;
SET LOCAL enable_bitmapscan = off;
EXPLAIN (ANALYZE, BUFFERS)
SELECT *
FROM measurement
WHERE session_id = (SELECT session_id FROM measurement ORDER BY id DESC LIMIT 1)
ORDER BY measured_at DESC
LIMIT 50;
ROLLBACK;
