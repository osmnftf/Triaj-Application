// gRPC çıkışı: geçit mesajlarını SensorService.StreamSensorData akışına yazar (client-streaming).
//
// Proto dosyası çalışma anında yüklenir (`--proto`); varsayılan depo kökündeki A'nın ham akış sözleşmesidir
// (proto/sensor_raw.proto, paket iot.sensors.raw). B'nin sensor.proto'su ayrı pakettir, bkz. ingest_sink.js.
//
// Servis yoksa veya akış koparsa geçit durmaz: mesajlar sayılarak atılır, en erken RETRY_MS sonra
// yeni akış açılır ve ilk olarak son device_info yeniden gönderilir (servis örnekleme hızlarını bilsin).
// Geri basınçta sensör paketleri bekler, ses atılır (ses bant genişliğinin çoğunu oluşturur).

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import grpc from '@grpc/grpc-js';
import protoLoader from '@grpc/proto-loader';

export const DEFAULT_PROTO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'proto', 'sensor_raw.proto');

const RETRY_MS = 1000;
const CLOSE_TIMEOUT_MS = 5000;

export function loadSensorService(protoPath = DEFAULT_PROTO) {
  const def = protoLoader.loadSync(protoPath, { keepCase: true, longs: Number, defaults: true, oneofs: true });
  return grpc.loadPackageDefinition(def).iot.sensors.raw.SensorService;
}

// Geçit mesajı (messages.js) → SensorData. Proto'ya bağımlı tek yer burasıdır.
export function toSensorData(msg, deviceId = '') {
  const out = {
    device_id: deviceId,
    timestamp: { seconds: Math.floor(msg.host_ts_ms / 1000), nanos: (msg.host_ts_ms % 1000) * 1e6 },
    session_id: msg.session_id ?? '',
  };
  switch (msg.kind) {
    case 'device_info':
      out.device_id = msg.device;
      out.device_info = {
        firmware: msg.fw, ppg_fs: msg.ppg_fs, imu_fs: msg.imu_fs, audio_fs: msg.audio_fs,
        frame_ms: msg.frame_ms, sensors: msg.sensors, simulated: msg.simulated,
      };
      break;
    case 'sensor_batch': {
      const { kind, session_id, host_ts_ms, temp_c, ...batch } = msg;
      out.sensor_batch = temp_c == null ? batch : { ...batch, temp_c };
      break;
    }
    case 'audio_chunk':
      out.audio = { sample_rate: msg.sample_rate, pcm16le: msg.pcm16le };
      break;
    case 'radar_chunk':
      out.radar = { data: msg.data };
      break;
    default:
      throw new Error(`unknown message kind ${msg.kind}`);
  }
  return out;
}

export class GrpcSink {
  constructor(address, { protoPath = DEFAULT_PROTO, includeAudio = true, retryMs = RETRY_MS, log = () => {}, now = Date.now } = {}) {
    const Service = loadSensorService(protoPath);
    this.client = new Service(address, grpc.credentials.createInsecure());   // yalnızca localhost / yerel ağ
    this.includeAudio = includeAudio;
    this.retryMs = retryMs;
    this.log = log;
    this.now = now;
    this.call = null;
    this.retryAt = 0;
    this.blocked = false;
    this.waiters = [];
    this.lastInfo = null;
    this.deviceId = '';
    this.written = 0;
    this.droppedAudio = 0;
    this.droppedOther = 0;
    this.streamErrors = 0;
    this.lastAck = null;
  }

  _release() {
    this.blocked = false;
    for (const resolve of this.waiters.splice(0)) resolve();
  }

  _open() {
    const call = this.client.StreamSensorData((err, ack) => {
      if (err) {
        this.streamErrors++;
        this.retryAt = this.now() + this.retryMs;
        this.log(`gRPC akışı kapandı: ${err.details || err.message}`);
      } else {
        this.lastAck = ack;
      }
      if (this.call === call) {
        this.call = null;
        this._release();
      }
    });
    call.on('error', () => {});   // hata yukarıdaki geri çağrıda ele alınır
    call.on('drain', () => {
      if (this.call === call) this._release();
    });
    this.call = call;
  }

  _send(data) {
    this.written++;
    if (this.call.write(data)) return undefined;
    this.blocked = true;
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  async write(msg) {
    if (msg.kind === 'device_info') {
      this.lastInfo = msg;
      this.deviceId = msg.device;
    }
    const isAudio = msg.kind === 'audio_chunk';
    if (isAudio && !this.includeAudio) return;
    if (isAudio && this.blocked) {
      this.droppedAudio++;
      return;
    }
    if (!this.call && this.now() >= this.retryAt) {
      this._open();
      if (this.lastInfo && msg !== this.lastInfo) await this._send(toSensorData(this.lastInfo));
    }
    if (!this.call) {   // servis yok ya da device_info gönderilirken akış koptu
      if (isAudio) this.droppedAudio++;
      else this.droppedOther++;
      return;
    }
    const pending = this._send(toSensorData(msg, this.deviceId));
    if (!isAudio) await pending;   // ses beklemez; tıkalıyken sonraki ses parçaları atılır
  }

  stats() {
    return {
      written: this.written, dropped_audio: this.droppedAudio, dropped_other: this.droppedOther,
      stream_errors: this.streamErrors,
    };
  }

  // Akışı kapatır ve servisin özetini (StreamResponse) döner; servis yanıt vermediyse null.
  async close() {
    const call = this.call;
    if (call) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, CLOSE_TIMEOUT_MS);
        call.once('status', () => {
          clearTimeout(timer);
          resolve();
        });
        call.end();
      });
    }
    this.client.close();
    return this.lastAck;
  }
}
