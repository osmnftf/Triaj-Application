#!/usr/bin/env node
// Referans cihaz ölçümünü (parmak oksimetresi, termometre) B'nin PostgreSQL'indeki `reference_measurement`
// tablosuna yazar ve oturumun sensör–referans farkını `vw_reference_difference` (içinde
// `fn_reference_deviation`) üzerinden raporlar. pc/reference.py aynı işi yerel SQLite için yapar.
//
//   node device_gateway/tools/store_reference.js --session <UUID> --hr 72 --spo2 97 --temp 36.6
//   node device_gateway/tools/store_reference.js --session <UUID> --report
//
// Bağlantı: DATABASE_URL (uygulama rolü yeter: reference_measurement INSERT + view SELECT). Bu tabloya
// yazan bir gRPC/SOAP ucu yok; uç eklenirse araç ona geçmeli. Solunum hızı için tabloda sütun yok.
// Referansın ölçüm anı --at ile verilir (yoksa şimdi): view her sensör satırını zamanca en yakın referansla eşler.

import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

// DB'deki CHECK'lerle aynı aralıklar (db/schema.sql, measurement). reference_measurement'ta CHECK yok;
// yanlış birimle (ör. °F) girilen değer sessizce karşılaştırmayı bozmasın diye burada reddedilir.
const RANGES = {
  reference_heart_rate: [20, 250],
  reference_spo2: [50, 100],
  reference_temperature: [25, 45],
};

export function checkSessionId(sessionId) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessionId ?? '')) {
    throw new Error('--session oturum UUID\'si olmalı');
  }
}

export function referenceRow({ sessionId, hr = null, spo2 = null, temp = null, at = null }) {
  checkSessionId(sessionId);
  const row = { session_id: sessionId, reference_heart_rate: hr, reference_spo2: spo2, reference_temperature: temp };
  for (const [col, [lo, hi]] of Object.entries(RANGES)) {
    const v = row[col];
    if (v == null) continue;
    if (!Number.isFinite(v) || v < lo || v > hi) throw new Error(`${col} = ${v}: ${lo}–${hi} aralığı dışında`);
  }
  if (Object.keys(RANGES).every((c) => row[c] == null)) throw new Error('en az biri gerekli: --hr, --spo2, --temp');
  if (at != null) {
    const t = new Date(at);
    if (Number.isNaN(t.getTime())) throw new Error(`--at okunamadı: ${at}`);
    row.measured_at = t.toISOString();
  }
  return row;
}

export async function insertReference(db, row) {
  const cols = Object.keys(row);
  const r = await db.query(
    `INSERT INTO reference_measurement(${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})
     RETURNING id, measured_at`,
    cols.map((c) => row[c]),
  );
  return r.rows[0];
}

// Sensör–referans mutlak farkının özeti. Fark fn_reference_deviation'dan gelir (view içinde).
export async function referenceReport(db, sessionId) {
  const r = await db.query(
    `SELECT count(heart_rate_difference)::int AS hr_n, round(avg(heart_rate_difference), 2) AS hr_mean_abs_diff,
            max(heart_rate_difference) AS hr_max_abs_diff,
            count(spo2_difference)::int AS spo2_n, round(avg(spo2_difference), 2) AS spo2_mean_abs_diff,
            max(spo2_difference) AS spo2_max_abs_diff
     FROM vw_reference_difference WHERE session_id = $1`,
    [sessionId],
  );
  const refs = await db.query(
    `SELECT id, measured_at, reference_heart_rate, reference_spo2, reference_temperature
     FROM reference_measurement WHERE session_id = $1 ORDER BY measured_at`,
    [sessionId],
  );
  return { references: refs.rows, difference: r.rows[0] };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values: a } = parseArgs({
    options: {
      session: { type: 'string' },
      hr: { type: 'string' },
      spo2: { type: 'string' },
      temp: { type: 'string' },
      at: { type: 'string' },
      report: { type: 'boolean', default: false },
    },
  });
  const num = (x) => (x == null ? null : Number(x));
  let row = null;
  try {
    checkSessionId(a.session);
    if (!a.report || a.hr || a.spo2 || a.temp) {
      row = referenceRow({ sessionId: a.session, hr: num(a.hr), spo2: num(a.spo2), temp: num(a.temp), at: a.at });
    }
  } catch (err) {
    console.error(`[reference] ${err.message}`);
    console.error('kullanım: node tools/store_reference.js --session UUID [--hr BPM] [--spo2 %] [--temp °C] [--at ISO] [--report]');
    process.exit(2);
  }
  if (!process.env.DATABASE_URL) {
    console.error('[reference] DATABASE_URL tanımlı değil');
    process.exit(2);
  }
  const { default: pg } = await import('pg');
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    if (row) {
      const r = await insertReference(db, row);
      console.log(`[reference] yazıldı: id ${r.id}, ${new Date(r.measured_at).toISOString()}`);
    }
    if (a.report) console.log(JSON.stringify(await referenceReport(db, a.session), null, 2));
  } catch (err) {
    console.error(`[reference] DB hatası: ${err.message}`);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
}
