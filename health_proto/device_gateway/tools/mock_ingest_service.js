#!/usr/bin/env node
// B'nin SensorIngest servisinin SAHTE karşılığı: istekleri toplar, kaydetmez. B'nin sunucusundaki giriş
// kontrolünü (session_id ve timestamp_ms zorunlu) taklit eder; DB kısıtlarını taklit etmez — onlar
// docs/integration_check.md'deki gerçek PostgreSQL denemesinde sınanır.
//
//   node tools/mock_ingest_service.js [--port 50051] [--proto DOSYA]

import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import grpc from '@grpc/grpc-js';
import { INGEST_PROTO, loadIngestService } from '../src/ingest_sink.js';

export async function startMockIngest({ port = 0, protoPath = INGEST_PROTO, onRequest = () => {} } = {}) {
  const server = new grpc.Server();
  let n = 0;
  server.addService(loadIngestService(protoPath).service, {
    StoreMeasurement(call, callback) {
      const d = call.request;
      onRequest(d);
      if (!d.session_id || !Number(d.timestamp_ms)) {
        callback(null, { success: false, measurement_id: '', message: 'session_id ve timestamp_ms zorunludur' });
        return;
      }
      callback(null, { success: true, measurement_id: String(++n), message: 'sahte servis: kaydedilmedi' });
    },
  });
  const bound = await new Promise((resolve, reject) => {
    server.bindAsync(`127.0.0.1:${port}`, grpc.ServerCredentials.createInsecure(), (err, p) => (err ? reject(err) : resolve(p)));
  });
  return { server, port: bound };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values: a } = parseArgs({
    options: { port: { type: 'string', default: '50051' }, proto: { type: 'string', default: INGEST_PROTO } },
  });
  const counts = {};
  const { port } = await startMockIngest({
    port: Number(a.port),
    protoPath: a.proto,
    onRequest: (d) => {
      counts[d.payload] = (counts[d.payload] ?? 0) + 1;
    },
  });
  console.log(`[mock] SensorIngest 127.0.0.1:${port} dinliyor (kaydetmez)`);
  setInterval(() => console.log('[mock]', JSON.stringify(counts)), 5000).unref();
}
