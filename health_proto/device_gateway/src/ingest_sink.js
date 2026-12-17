// B'nin servisine çıkış: SensorIngest.StoreMeasurement (unary, her çağrı bir `measurement` satırı).
//
// B'nin sensor.proto'su (depo kökü, proto/sensor.proto) ham örnek taşımaz, yalnızca türetilmiş değer taşır.
// Geçit her pencerede (varsayılan 1 s) kendi hesaplayabildiklerini yollar: ivme ortalaması (Motion),
// deri sıcaklığı medyanı (Temperature), ses RMS'i (AudioLevel). Nabız ve SpO2 geçitte bilinmez; onları
// analiz sonucundan tools/store_analysis.js yazar. Ham PPG DB'ye gitmez (bkz. docs/integration_check.md).
//
// Çağrılar geçidi bekletmez: en fazla MAX_IN_FLIGHT çağrı açık kalır, fazlası sayılarak atılır.
// Servisin `success: false` yanıtı (ör. DB CHECK ihlali) `rejected` sayacına ve ilk mesajı log'a gider.

import grpc from '@grpc/grpc-js';
import protoLoader from '@grpc/proto-loader';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Depo kökündeki B'nin sözleşmesi (proto/sensor.proto); kopya tutulmaz.
export const INGEST_PROTO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'proto', 'sensor.proto');

const WINDOW_MS = 1000;
const MAX_IN_FLIGHT = 16;
const DEADLINE_MS = 3000;

export function loadIngestService(protoPath = INGEST_PROTO) {
  const def = protoLoader.loadSync(protoPath, { keepCase: true, longs: String, defaults: true, oneofs: true });
  return grpc.loadPackageDefinition(def).iot.sensors.SensorIngest;
}

const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// PCM16LE → 0–1 arası RMS (tam ölçek = 1).
export function pcmRms(buffers) {
  let sum = 0;
  let n = 0;
  for (const b of buffers) {
    for (let i = 0; i + 1 < b.length; i += 2) {
      const x = b.readInt16LE(i) / 32768;
      sum += x * x;
      n++;
    }
  }
  return n ? Math.sqrt(sum / n) : null;
}

// Bir penceredeki mesajlar → StoreMeasurement istekleri (oneof başına bir istek).
export function windowToRequests(win, { subjectCode, sessionId }) {
  const base = { subject_code: subjectCode, session_id: sessionId, timestamp_ms: String(win.endMs) };
  const out = [];
  if (win.ax.length) {
    out.push({ ...base, motion: { ax: mean(win.ax), ay: mean(win.ay), az: mean(win.az) } });
  }
  if (win.temp.length) out.push({ ...base, temperature: { celsius: median(win.temp) } });
  const rms = pcmRms(win.pcm);
  if (rms !== null) out.push({ ...base, audio: { rms, sample_rate: win.audioFs } });
  return out;
}

const emptyWindow = (startMs) => ({ startMs, endMs: startMs, ax: [], ay: [], az: [], temp: [], pcm: [], audioFs: 0 });

export class IngestSink {
  constructor(address, { sessionId, subjectCode = '', protoPath = INGEST_PROTO, includeAudio = true,
    windowMs = WINDOW_MS, log = () => {} } = {}) {
    if (!sessionId) throw new Error('IngestSink: session_id zorunlu (B\'nin servisi boş oturumu reddeder)');
    const Service = loadIngestService(protoPath);
    this.client = new Service(address, grpc.credentials.createInsecure());   // yalnızca localhost / yerel ağ
    this.ids = { sessionId, subjectCode };
    this.includeAudio = includeAudio;
    this.windowMs = windowMs;
    this.log = log;
    this.win = null;
    this.pending = new Set();
    this.sent = 0;
    this.stored = 0;
    this.rejected = 0;
    this.errors = 0;
    this.dropped = 0;
    this.lastReply = null;
    this.firstRejection = null;
  }

  write(msg) {
    if (msg.kind !== 'sensor_batch' && msg.kind !== 'audio_chunk') return;   // HELLO ve radar: B'nin proto'sunda karşılığı yok
    if (msg.kind === 'audio_chunk' && !this.includeAudio) return;
    if (this.win && msg.host_ts_ms - this.win.startMs >= this.windowMs) this._flush();
    this.win ??= emptyWindow(msg.host_ts_ms);
    const w = this.win;
    w.endMs = msg.host_ts_ms;
    if (msg.kind === 'sensor_batch') {
      w.ax.push(...msg.accel_x);
      w.ay.push(...msg.accel_y);
      w.az.push(...msg.accel_z);
      if (msg.temp_c != null) w.temp.push(msg.temp_c);
    } else {
      w.pcm.push(msg.pcm16le);
      w.audioFs = msg.sample_rate;
    }
  }

  _flush() {
    const win = this.win;
    this.win = null;
    if (!win) return;
    for (const req of windowToRequests(win, this.ids)) this._call(req);
  }

  _call(req) {
    if (this.pending.size >= MAX_IN_FLIGHT) {
      this.dropped++;
      return;
    }
    this.sent++;
    const p = new Promise((resolve) => {
      this.client.StoreMeasurement(req, { deadline: Date.now() + DEADLINE_MS }, (err, reply) => {
        if (err) {
          this.errors++;
          if (this.errors === 1) this.log(`StoreMeasurement hatası: ${err.details || err.message}`);
        } else if (reply.success) {
          this.stored++;
          this.lastReply = reply;
        } else {
          this.rejected++;
          if (!this.firstRejection) {
            this.firstRejection = reply.message;
            this.log(`servis reddetti: ${reply.message}`);
          }
        }
        resolve();
      });
    });
    this.pending.add(p);
    p.then(() => this.pending.delete(p));
  }

  stats() {
    return { sent: this.sent, stored: this.stored, rejected: this.rejected, errors: this.errors, dropped: this.dropped };
  }

  async close() {
    this._flush();
    await Promise.all([...this.pending]);
    this.client.close();
    return this.lastReply;
  }
}
