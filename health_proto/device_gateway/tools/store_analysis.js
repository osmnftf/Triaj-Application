#!/usr/bin/env node
// Analiz sonucunu (analysis_result v1.0) B'nin SensorIngest.StoreMeasurement'ına yazar: nabız + SpO2
// (HeartRate) ve deri sıcaklığı (Temperature). Geçit ham sinyalden nabız bilemediği için bu değerler
// DB'ye analizden sonra bu yolla girer.
//
//   python analysis/analyze.py --stream data/s.bin > data/s.json
//   node device_gateway/tools/store_analysis.js --ingest 127.0.0.1:50051 --session <UUID> --subject S900 data/s.json
//
// `quality.status = retry` ise hiçbir şey yazılmaz (kalite kapısı: yorum yok, değer yok). SpO2 yoksa nabız da
// yazılamaz: B'nin proto'sunda alanlar proto3 `double`, boş değer 0 olarak gider ve `measurement.spo2`
// CHECK'i (50–100) satırı reddeder. Bu durumda atlanır ve nedeni yazılır (bkz. docs/integration_check.md).

import fs from 'node:fs';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import grpc from '@grpc/grpc-js';
import { INGEST_PROTO, loadIngestService } from '../src/ingest_sink.js';

export function analysisToRequests(result, { sessionId, subjectCode = '', timestampMs = null }) {
  const ts = timestampMs ?? Date.parse(result.analyzed_at);
  if (!Number.isFinite(ts)) throw new Error('zaman damgası yok: analyzed_at okunamadı, --timestamp-ms verin');
  const base = { subject_code: subjectCode, session_id: sessionId, timestamp_ms: String(ts) };
  const requests = [];
  const skipped = [];
  if (result.quality?.status === 'retry') {
    skipped.push(`kalite kapısı: retry (${(result.quality.reasons ?? []).map((r) => r.code).join(', ')})`);
    return { requests, skipped };
  }
  const v = result.vitals ?? {};
  const hr = v.heart_rate?.value;
  const spo2 = v.spo2?.value;
  if (hr != null && spo2 != null) requests.push({ ...base, heart_rate: { bpm: hr, spo2 } });
  else if (hr != null) skipped.push('heart_rate: SpO2 yok; proto boş değer taşıyamıyor (0 → DB CHECK reddeder)');
  else skipped.push('heart_rate: değer yok');
  const temp = v.skin_temperature?.value;
  if (temp != null) requests.push({ ...base, temperature: { celsius: temp } });
  else skipped.push('skin_temperature: değer yok');
  return { requests, skipped };
}

export async function storeRequests(address, requests, { protoPath = INGEST_PROTO } = {}) {
  const Service = loadIngestService(protoPath);
  const client = new Service(address, grpc.credentials.createInsecure());
  const replies = [];
  try {
    for (const req of requests) {
      replies.push(await new Promise((resolve, reject) => {
        client.StoreMeasurement(req, { deadline: Date.now() + 5000 }, (err, r) => (err ? reject(err) : resolve(r)));
      }));
    }
  } finally {
    client.close();
  }
  return replies;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values: a, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      ingest: { type: 'string' },
      session: { type: 'string' },
      subject: { type: 'string', default: '' },
      proto: { type: 'string', default: INGEST_PROTO },
      'timestamp-ms': { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
    },
  });
  if (!a.session || positionals.length !== 1 || (!a.ingest && !a['dry-run'])) {
    console.error('kullanım: node tools/store_analysis.js --ingest HOST:PORT --session UUID [--subject KOD]');
    console.error('                                       [--timestamp-ms MS] [--dry-run] SONUÇ.json|-');
    process.exit(2);
  }
  const src = positionals[0] === '-' ? 0 : positionals[0];
  const result = JSON.parse(fs.readFileSync(src, 'utf8'));
  const { requests, skipped } = analysisToRequests(result, {
    sessionId: a.session,
    subjectCode: a.subject,
    timestampMs: a['timestamp-ms'] ? Number(a['timestamp-ms']) : null,
  });
  for (const s of skipped) console.error('[store] atlandı:', s);
  if (a['dry-run']) {
    console.log(JSON.stringify(requests, null, 2));
    process.exit(0);
  }
  const replies = await storeRequests(a.ingest, requests, { protoPath: a.proto });
  for (const [i, r] of replies.entries()) console.log(`[store] ${Object.keys(requests[i]).at(-1)}:`, JSON.stringify(r));
  process.exit(replies.every((r) => r.success) ? 0 : 1);
}
