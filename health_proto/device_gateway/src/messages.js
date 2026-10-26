// Çerçeve → geçit mesajı. Seri çerçevedeki JSON'u dil bağımsız, düz bir yapıya çevirir.
//
// Bu yapı B'nin sensor.proto'su için ÖNERİDİR (docs/gateway_messages.md). sensor.proto sabitlenince
// gRPC çevirisi grpc_sink.js içinde yapılır; bu dosya proto'ya bağımlı değildir.

import { FrameType } from './frames.js';

const num = (xs) => (Array.isArray(xs) ? xs.map(Number) : []);

export function toMessage(frame, ctx) {
  const base = { session_id: ctx.sessionId ?? null, host_ts_ms: ctx.hostTsMs };
  switch (frame.type) {
    case FrameType.HELLO: {
      const h = JSON.parse(frame.payload.toString('utf8'));
      return {
        kind: 'device_info',
        ...base,
        device: String(h.device ?? ''),
        fw: String(h.fw ?? ''),
        ppg_fs: Number(h.ppg_fs ?? 0),
        imu_fs: Number(h.imu_fs ?? 0),
        audio_fs: Number(h.audio_fs ?? 0),
        frame_ms: Number(h.frame_ms ?? 0),
        sensors: { ...(h.sensors ?? {}) },
        simulated: Boolean(h.simulated ?? false),
      };
    }
    case FrameType.SENSORS: {
      const s = JSON.parse(frame.payload.toString('utf8'));
      const ppg = s.ppg ?? {};
      const imu = s.imu ?? {};
      return {
        kind: 'sensor_batch',
        ...base,
        device_t_ms: Number(s.t ?? 0),
        seq: Number(s.seq ?? 0),
        ppg_ir: num(ppg.ir),
        ppg_red: num(ppg.red),
        accel_x: num(imu.ax),
        accel_y: num(imu.ay),
        accel_z: num(imu.az),
        gyro_x: num(imu.gx),
        gyro_y: num(imu.gy),
        gyro_z: num(imu.gz),
        temp_c: s.temp_c == null ? null : Number(s.temp_c),
      };
    }
    case FrameType.AUDIO:
      return { kind: 'audio_chunk', ...base, sample_rate: ctx.audioFs, pcm16le: frame.payload };
    case FrameType.RADAR:
      return { kind: 'radar_chunk', ...base, data: frame.payload };
    default:
      throw new Error(`unknown frame type ${frame.type}`);
  }
}
