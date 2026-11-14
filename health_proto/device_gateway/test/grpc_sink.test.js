import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FrameType, encodeFrame, encodeJson } from '../src/frames.js';
import { Gateway } from '../src/gateway.js';
import { GrpcSink, toSensorData } from '../src/grpc_sink.js';
import { startMockService } from '../tools/mock_sensor_service.js';

const hello = { device: 'health_node', fw: '0.1.0', ppg_fs: 100, imu_fs: 50, audio_fs: 16000, frame_ms: 250,
  sensors: { max30102: true, mr60bha2: false }, simulated: true };
const sensors = (seq, extra = {}) => encodeJson(FrameType.SENSORS, {
  t: (seq + 1) * 250, seq, ppg: { ir: [120000, 120010], red: [95000, 95005] },
  imu: { ax: [0.5], ay: [0], az: [1], gx: [0], gy: [0], gz: [-2.5] }, temp_c: 33.5, ...extra,
});

async function shutdown(server) {
  await new Promise((r) => server.tryShutdown(r));
}

test('toSensorData: zaman damgası, oneof ve eksik sıcaklık', () => {
  const base = { session_id: null, host_ts_ms: 1_700_000_000_123 };
  const batch = toSensorData({ kind: 'sensor_batch', ...base, device_t_ms: 250, seq: 0, ppg_ir: [1], ppg_red: [2],
    accel_x: [], accel_y: [], accel_z: [], gyro_x: [], gyro_y: [], gyro_z: [], temp_c: null }, 'dev');
  assert.deepEqual(batch.timestamp, { seconds: 1_700_000_000, nanos: 123_000_000 });
  assert.equal(batch.session_id, '');
  assert.equal(batch.device_id, 'dev');
  assert.ok(!('temp_c' in batch.sensor_batch), 'okunamayan sıcaklık alan olarak gönderilmez');
  assert.ok(!('kind' in batch.sensor_batch));
  assert.throws(() => toSensorData({ kind: 'bilinmeyen', ...base }));
});

test('çerçeveler gRPC akışıyla servise ulaşır', async () => {
  const got = [];
  const { server, port } = await startMockService({ onMessage: (m) => got.push(m) });
  const sink = new GrpcSink(`127.0.0.1:${port}`);
  const gw = new Gateway(sink, { sessionId: '12', now: () => 5000 });
  const pcm = Buffer.from([1, 0, 255, 127]);
  await gw.push(Buffer.concat([
    encodeJson(FrameType.HELLO, hello), sensors(0), sensors(1, { temp_c: null }),
    encodeFrame(FrameType.AUDIO, pcm), encodeFrame(FrameType.RADAR, Buffer.from([9, 8])),
  ]));
  const ack = await sink.close();
  await shutdown(server);

  assert.deepEqual(got.map((m) => m.payload), ['device_info', 'sensor_batch', 'sensor_batch', 'audio', 'radar']);
  assert.equal(ack.success, true);
  assert.equal(ack.received, 5);
  const [info, s0, s1, audio, radar] = got;
  assert.equal(info.device_id, 'health_node');
  assert.equal(info.device_info.firmware, '0.1.0');
  assert.equal(info.device_info.ppg_fs, 100);
  assert.deepEqual(info.device_info.sensors, { max30102: true, mr60bha2: false });
  assert.equal(info.device_info.simulated, true);
  assert.equal(s0.device_id, 'health_node', 'device_id HELLO\'dan sonraki mesajlara taşınır');
  assert.equal(s0.session_id, '12');
  assert.equal(Number(s0.timestamp.seconds), 5);
  assert.deepEqual(s0.sensor_batch.ppg_ir, [120000, 120010]);
  assert.deepEqual(s0.sensor_batch.gyro_z, [-2.5]);
  assert.equal(s0.sensor_batch.temp_c, 33.5);
  assert.equal(s0.sensor_batch._temp_c, 'temp_c');
  assert.equal(s1.sensor_batch._temp_c, undefined, 'okunamayan sıcaklık yok olarak gelir (0 değil)');
  assert.equal(audio.audio.sample_rate, 16000);
  assert.deepEqual(Buffer.from(audio.audio.pcm16le), pcm);
  assert.deepEqual(Buffer.from(radar.radar.data), Buffer.from([9, 8]));
  assert.deepEqual(sink.stats(), { written: 5, dropped_audio: 0, dropped_other: 0, stream_errors: 0 });
});

test('--no-audio: ses servise gönderilmez', async () => {
  const got = [];
  const { server, port } = await startMockService({ onMessage: (m) => got.push(m.payload) });
  const sink = new GrpcSink(`127.0.0.1:${port}`, { includeAudio: false });
  const gw = new Gateway(sink);
  await gw.push(Buffer.concat([encodeJson(FrameType.HELLO, hello), encodeFrame(FrameType.AUDIO, Buffer.alloc(8)), sensors(0)]));
  await sink.close();
  await shutdown(server);
  assert.deepEqual(got, ['device_info', 'sensor_batch']);
});

test('servis yokken geçit durmaz; servis gelince device_info ile yeniden başlar', async () => {
  // Önce boş bir port bul, sonra kapat: o adreste servis yok.
  const probe = await startMockService();
  const port = probe.port;
  await shutdown(probe.server);

  let clock = 0;
  const sink = new GrpcSink(`127.0.0.1:${port}`, { retryMs: 1000, now: () => clock });
  const gw = new Gateway(sink);
  await gw.push(Buffer.concat([encodeJson(FrameType.HELLO, hello), sensors(0)]));
  for (let i = 0; i < 100 && sink.streamErrors === 0; i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal(sink.streamErrors, 1);
  await gw.push(sensors(1));   // yeniden deneme süresi dolmadı → atılır, yeni akış açılmaz
  assert.equal(sink.stats().dropped_other, 1);
  assert.equal(sink.streamErrors, 1);

  const got = [];
  const { server } = await startMockService({ port, onMessage: (m) => got.push(m.payload) });
  // gRPC kanalı kendi geri çekilme süresinden (~1 s) sonra bağlanır; o zamana kadar denemeler atılır.
  for (let i = 0; i < 20 && got.length === 0; i++) {
    clock += 2000;
    await gw.push(sensors(2 + i));
    await new Promise((r) => setTimeout(r, 300));
  }
  const ack = await sink.close();
  await shutdown(server);
  assert.deepEqual(got, ['device_info', 'sensor_batch'], 'yeni akış son device_info ile başlar');
  assert.equal(ack.received, 2);
});
