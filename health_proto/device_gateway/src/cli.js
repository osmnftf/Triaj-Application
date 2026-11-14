#!/usr/bin/env node
// Cihaz geçidi komut satırı (sahibi: A, destek: B).
//
//   node src/cli.js --port COM5                               # ESP32, JSONL → stdout
//   node src/cli.js --port socket://127.0.0.1:7000 --out data/gw.jsonl --no-audio
//   node src/cli.js --port socket://127.0.0.1:7000 --grpc 127.0.0.1:50051 --session 12 --reconnect
//
// Çıkış: --grpc verilirse SensorService'e gRPC akışı; --out verilirse (veya --grpc yoksa) JSONL.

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
    session: { type: 'string' },
    'no-audio': { type: 'boolean', default: false },
    reconnect: { type: 'boolean', default: false },
    duration: { type: 'string', default: '0' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (a.help || !a.port) {
  console.error('kullanım: node src/cli.js --port COM5|socket://host:port [--grpc HOST:PORT [--proto DOSYA]]');
  console.error('                         [--out FILE|-] [--session ID] [--no-audio] [--reconnect]');
  console.error('                         [--duration SANİYE] [--baud 921600]');
  process.exit(a.help ? 0 : 2);
}

const log = (...xs) => console.error('[gateway]', ...xs);
const includeAudio = !a['no-audio'];

const sinks = [];
let grpcSink = null;
if (a.grpc) {
  // gRPC paketleri yalnızca istenirse yüklenir; JSONL kullanımı onlarsız çalışır.
  const { GrpcSink, DEFAULT_PROTO } = await import('./grpc_sink.js');
  grpcSink = new GrpcSink(a.grpc, { protoPath: a.proto ?? DEFAULT_PROTO, includeAudio, log });
  sinks.push(grpcSink);
  log(`gRPC: ${a.grpc} (proto: ${path.basename(a.proto ?? DEFAULT_PROTO)})`);
}
const out = a.out ?? (a.grpc ? null : '-');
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
const summary = () => JSON.stringify(grpcSink ? { ...gw.summary(), grpc: grpcSink.stats() } : gw.summary());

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
log('özet', summary());
