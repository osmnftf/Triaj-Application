#!/usr/bin/env node
// Cihaz geçidi komut satırı (sahibi: A, destek: B).
//
//   node src/cli.js --port COM5                               # ESP32, JSONL → stdout
//   node src/cli.js --port socket://127.0.0.1:7000 --out data/gw.jsonl --no-audio
//   node src/cli.js --port socket://127.0.0.1:7000 --reconnect
//
// Hafta 2: çıkış JSONL. Hafta 3: --sink grpc (B'nin sensor.proto'su sabitlenince).

import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { Gateway } from './gateway.js';
import { JsonlSink } from './sinks.js';
import { openSource } from './sources.js';

const { values: a } = parseArgs({
  options: {
    port: { type: 'string' },
    baud: { type: 'string', default: '921600' },
    out: { type: 'string', default: '-' },
    session: { type: 'string' },
    'no-audio': { type: 'boolean', default: false },
    reconnect: { type: 'boolean', default: false },
    duration: { type: 'string', default: '0' },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (a.help || !a.port) {
  console.error('kullanım: node src/cli.js --port COM5|socket://host:port [--out FILE|-] [--session ID]');
  console.error('                         [--no-audio] [--reconnect] [--duration SANİYE] [--baud 921600]');
  process.exit(a.help ? 0 : 2);
}

const log = (...xs) => console.error('[gateway]', ...xs);

let outStream = process.stdout;
if (a.out !== '-') {
  fs.mkdirSync(path.dirname(path.resolve(a.out)), { recursive: true });
  outStream = fs.createWriteStream(a.out);
}
const sink = new JsonlSink(outStream, { includeAudio: !a['no-audio'] });
const gw = new Gateway(sink, { sessionId: a.session ?? null });

let stopping = false;
let current = null;
const stop = () => {
  stopping = true;
  current?.destroy();
};
process.on('SIGINT', stop);
const durationS = Number(a.duration);
if (durationS > 0) setTimeout(stop, durationS * 1000).unref();

const timer = setInterval(() => log(JSON.stringify(gw.summary())), 5000);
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
log('özet', JSON.stringify(gw.summary()));
