#!/usr/bin/env node
// Cihaz geçidi komut satırı (sahibi: A, destek: B).
//
//   node src/cli.js --port COM5                               # ESP32, JSONL → stdout
//   node src/cli.js --port socket://127.0.0.1:7000 --out data/gw.jsonl --no-audio
//   node src/cli.js --port socket://127.0.0.1:7000 --grpc 127.0.0.1:50051 --session 12 --reconnect
//   node src/cli.js --port socket://127.0.0.1:7000 --ingest 127.0.0.1:50051 --session <UUID> --subject S900
//   node src/cli.js --port socket://127.0.0.1:7000 --ingest 127.0.0.1:50051 //        --soap http://127.0.0.1:8001/session --subject S900 --consent        # oturumu SOAP ile açar
//
// Çıkış: --grpc verilirse SensorService'e gRPC akışı (A'nın öneri proto'su, ham örnekler); --ingest verilirse
// B'nin SensorIngest.StoreMeasurement'ına saniyelik türetilmiş değerler; --out verilirse (veya ikisi de yoksa) JSONL.

import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { Gateway } from './gateway.js';
import { JsonlSink, TeeSink } from './sinks.js';
import { openSource } from './sources.js';

const { values: a } = parseArgs({
  options: {
    port: { type: 'string' },
    baud: { type: 'string', default: '921600' },
    out: { type: 'string' },
    grpc: { type: 'string' },
    proto: { type: 'string' },
    ingest: { type: 'string' },
    'ingest-proto': { type: 'string' },
    session: { type: 'string' },
    subject: { type: 'string', default: '' },
    soap: { type: 'string' },
    device: { type: 'string', default: 'health_node' },
    consent: { type: 'boolean', default: false },
    'no-audio': { type: 'boolean', default: false },
    reconnect: { type: 'boolean', default: false },
    duration: { type: 'string', default: '0' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (a.help || !a.port) {
  console.error('kullanım: node src/cli.js --port COM5|socket://host:port [--grpc HOST:PORT [--proto DOSYA]]');
  console.error('                         [--ingest HOST:PORT --session UUID [--subject KOD] [--ingest-proto DOSYA]]');
  console.error('                         [--soap URL --subject KOD --consent [--device KOD]]  (--session yerine)');
  console.error('                         [--out FILE|-] [--session ID] [--no-audio] [--reconnect]');
  console.error('                         [--duration SANİYE] [--baud 921600]');
  process.exit(a.help ? 0 : 2);
}

const log = (...xs) => console.error('[gateway]', ...xs);
const includeAudio = !a['no-audio'];

// --soap: oturum B'nin SOAP SessionService.StartSession'ıyla açılır, UUID --session yerine geçer.
if (a.soap) {
  if (a.session) {
    console.error('--soap ile --session birlikte verilmez (oturumu SOAP açar)');
    process.exit(2);
  }
  const { startSession } = await import('./soap_session.js');
  try {
    const r = await startSession(a.soap, { subjectCode: a.subject, deviceCode: a.device, consentGiven: a.consent });
    a.session = r.sessionId;
    log(`SOAP oturumu açıldı: ${r.sessionId} (${r.status}) — ${a.subject}, ${a.device}`);
  } catch (err) {
    console.error(`[gateway] SOAP StartSession başarısız: ${err.message}`);
    process.exit(2);
  }
}

const sinks = [];
let grpcSink = null;
if (a.grpc) {
  // gRPC paketleri yalnızca istenirse yüklenir; JSONL kullanımı onlarsız çalışır.
  const { GrpcSink, DEFAULT_PROTO } = await import('./grpc_sink.js');
  grpcSink = new GrpcSink(a.grpc, { protoPath: a.proto ?? DEFAULT_PROTO, includeAudio, log });
  sinks.push(grpcSink);
  log(`gRPC: ${a.grpc} (proto: ${path.basename(a.proto ?? DEFAULT_PROTO)})`);
}
let ingestSink = null;
if (a.ingest) {
  if (!a.session) {
    console.error("--ingest için --session (B'nin session tablosundaki UUID) zorunlu");
    process.exit(2);
  }
  const { IngestSink, INGEST_PROTO } = await import('./ingest_sink.js');
  const protoPath = a['ingest-proto'] ?? INGEST_PROTO;
  ingestSink = new IngestSink(a.ingest, { sessionId: a.session, subjectCode: a.subject, protoPath, includeAudio, log });
  sinks.push(ingestSink);
  log(`ingest: ${a.ingest} (proto: ${path.basename(protoPath)})`);
}
const out = a.out ?? (a.grpc || a.ingest ? null : '-');
if (out) {
  let outStream = process.stdout;
  if (out !== '-') {
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    outStream = fs.createWriteStream(out);
  }
  sinks.push(new JsonlSink(outStream, { includeAudio }));
}
const sink = sinks.length === 1 ? sinks[0] : new TeeSink(sinks);
const gw = new Gateway(sink, { sessionId: a.session ?? null });
const summary = () => JSON.stringify({
  ...gw.summary(),
  ...(grpcSink && { grpc: grpcSink.stats() }),
  ...(ingestSink && { ingest: ingestSink.stats() }),
});

let stopping = false;
let current = null;
const stop = () => {
  stopping = true;
  current?.destroy();
};
process.on('SIGINT', stop);
const durationS = Number(a.duration);
if (durationS > 0) setTimeout(stop, durationS * 1000).unref();

const timer = setInterval(() => log(summary()), 5000);
timer.unref();

let backoffMs = 500;
while (!stopping) {
  try {
    current = await openSource(a.port, { baud: Number(a.baud) });
    log(`bağlandı: ${a.port}`);
    backoffMs = 500;
    await gw.run(current);
    log('kaynak kapandı');
  } catch (err) {
    if (!stopping) log(`hata: ${err.message}`);
  }
  if (!a.reconnect || stopping) break;
  log(`${backoffMs} ms sonra yeniden bağlanılacak`);
  await new Promise((r) => setTimeout(r, backoffMs));
  backoffMs = Math.min(backoffMs * 2, 5000);
}

clearInterval(timer);
await sink.close();
if (grpcSink) log('servis yanıtı', JSON.stringify(grpcSink.lastAck));
if (ingestSink) log('ingest son yanıt', JSON.stringify(ingestSink.lastReply));
log('özet', summary());
