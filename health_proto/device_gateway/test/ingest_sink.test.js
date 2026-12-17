import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FrameType, encodeFrame, encodeJson } from '../src/frames.js';
import { Gateway } from '../src/gateway.js';
import { IngestSink, pcmRms, windowToRequests } from '../src/ingest_sink.js';
import { analysisToRequests, storeRequests } from '../tools/store_analysis.js';
import { startMockIngest } from '../tools/mock_ingest_service.js';

const SESSION = '0b0f6c1e-1111-4222-8333-444455556666';
const hello = { device: 'health_node', fw: '0.1.0', ppg_fs: 100, imu_fs: 50, audio_fs: 16000, frame_ms: 250,
  sensors: {}, simulated: true };
const sensors = (seq, extra = {}) => encodeJson(FrameType.SENSORS, {
  t: (seq + 1) * 250, seq, ppg: { ir: [120000], red: [95000] },
  imu: { ax: [0.1, 0.3], ay: [0, 0], az: [1, 1], gx: [0], gy: [0], gz: [0] }, temp_c: 33 + seq, ...extra,
});
const pcm = (v, n = 4) => {
  const b = Buffer.alloc(2 * n);
  for (let i = 0; i < n; i++) b.writeInt16LE(i % 2 ? -v : v, 2 * i);
  return b;
};

async function shutdown(server) {
  await new Promise((r) => server.tryShutdown(r));
}

test('pcmRms: tam ölçek 1, sessizlik 0, veri yoksa null', () => {
  assert.equal(pcmRms([pcm(16384)]), 0.5);
  assert.equal(pcmRms([pcm(0)]), 0);
  assert.equal(pcmRms([]), null);
});

test('windowToRequests: oneof başına bir istek, boş sinyal gönderilmez', () => {
  const ids = { sessionId: SESSION, subjectCode: 'S900' };
  const reqs = windowToRequests({ endMs: 5000, ax: [0, 1], ay: [0, 0], az: [1, 1], temp: [33, 35, 34], pcm: [], audioFs: 0 }, ids);
  assert.deepEqual(reqs.map((r) => Object.keys(r).at(-1)), ['motion', 'temperature']);
  assert.deepEqual(reqs[0].motion, { ax: 0.5, ay: 0, az: 1 });
  assert.equal(reqs[1].temperature.celsius, 34, 'sıcaklık medyanı');
  assert.equal(reqs[0].timestamp_ms, '5000');
  assert.equal(reqs[0].session_id, SESSION);
  assert.deepEqual(windowToRequests({ endMs: 1, ax: [], ay: [], az: [], temp: [], pcm: [], audioFs: 0 }, ids), []);
});

test('oturumsuz IngestSink kurulmaz', () => {
  assert.throws(() => new IngestSink('127.0.0.1:1', {}), /session_id/);
});

test('geçit → IngestSink → sahte SensorIngest: saniyelik pencere', async () => {
  const got = [];
  const { server, port } = await startMockIngest({ onRequest: (d) => got.push(d) });
  let t = 10_000;
  const sink = new IngestSink(`127.0.0.1:${port}`, { sessionId: SESSION, subjectCode: 'S900' });
  const gw = new Gateway(sink, { sessionId: SESSION, now: () => t });
  await gw.push(encodeJson(FrameType.HELLO, hello));
  for (let seq = 0; seq < 8; seq++) {   // 8 × 250 ms = 2 pencere
    t = 10_000 + seq * 250;
    await gw.push(Buffer.concat([sensors(seq), encodeFrame(FrameType.AUDIO, pcm(16384))]));
  }
  await gw.push(encodeFrame(FrameType.RADAR, Buffer.from([1])));
  await sink.close();
  await shutdown(server);

  assert.deepEqual(got.map((d) => d.payload), ['motion', 'temperature', 'audio', 'motion', 'temperature', 'audio']);
  assert.ok(got.every((d) => d.session_id === SESSION && d.subject_code === 'S900'));
  assert.equal(got[0].timestamp_ms, '10750', 'pencerenin son paketinin zamanı');
  assert.equal(got[3].timestamp_ms, '11750');
  assert.ok(Math.abs(got[0].motion.ax - 0.2) < 1e-9);
  assert.equal(got[1].temperature.celsius, 34.5, 'seq 0–3 → 33..36, medyan 34.5');
  assert.equal(got[2].audio.rms, 0.5);
  assert.equal(got[2].audio.sample_rate, 16000);
  assert.deepEqual(sink.stats(), { sent: 6, stored: 6, rejected: 0, errors: 0, dropped: 0 });
});

test('servis yoksa geçit durmaz, hata sayılır', async () => {
  const sink = new IngestSink('127.0.0.1:1', { sessionId: SESSION });
  const gw = new Gateway(sink, { sessionId: SESSION, now: () => 0 });
  await gw.push(sensors(0));
  await sink.close();
  assert.equal(sink.stats().errors, sink.stats().sent);
  assert.ok(sink.stats().sent > 0);
});

const result = (over = {}) => ({
  analyzed_at: '2026-12-13T10:00:00+00:00',
  quality: { status: 'ok', reasons: [] },
  vitals: { heart_rate: { value: 72.3 }, spo2: { value: 97 }, skin_temperature: { value: 33.15 } },
  ...over,
});

test('analysisToRequests: nabız+SpO2 ve sıcaklık; retry atlanır, SpO2 olmadan nabız yazılır', () => {
  const ids = { sessionId: SESSION, subjectCode: 'S900' };
  const ok = analysisToRequests(result(), ids);
  assert.deepEqual(ok.requests.map((r) => Object.keys(r).at(-1)), ['heart_rate', 'temperature']);
  assert.deepEqual(ok.requests[0].heart_rate, { bpm: 72.3, spo2: 97 });
  assert.equal(ok.requests[0].timestamp_ms, String(Date.parse('2026-12-13T10:00:00Z')));
  assert.deepEqual(ok.skipped, []);

  const retry = analysisToRequests(result({ quality: { status: 'retry', reasons: [{ code: 'motion' }] } }), ids);
  assert.deepEqual(retry.requests, []);
  assert.match(retry.skipped[0], /retry \(motion\)/);

  const noSpo2 = analysisToRequests(result({ vitals: { heart_rate: { value: 70 }, spo2: { value: null } } }), ids);
  assert.deepEqual(noSpo2.requests[0].heart_rate, { bpm: 70 });
  assert.match(noSpo2.skipped[0], /spo2: değer yok/);

  assert.equal(analysisToRequests(result(), { ...ids, timestampMs: 42 }).requests[0].timestamp_ms, '42');
});

test('storeRequests: analiz sonucu sahte servise yazılır', async () => {
  const got = [];
  const { server, port } = await startMockIngest({ onRequest: (d) => got.push(d) });
  const { requests } = analysisToRequests(result(), { sessionId: SESSION });
  const replies = await storeRequests(`127.0.0.1:${port}`, requests);
  await shutdown(server);
  assert.ok(replies.every((r) => r.success));
  assert.deepEqual(got.map((d) => d.payload), ['heart_rate', 'temperature']);
  assert.equal(got[0].heart_rate.bpm, 72.3);
});

test('storeRequests: SpO2 gönderilmezse sunucu alanı boş görür (0 değil)', async () => {
  const got = [];
  const { server, port } = await startMockIngest({ onRequest: (d) => got.push(d) });
  const { requests } = analysisToRequests(result({ vitals: { heart_rate: { value: 70 } } }), { sessionId: SESSION });
  await storeRequests(`127.0.0.1:${port}`, requests);
  await shutdown(server);
  assert.equal(got[0].heart_rate.bpm, 70);
  assert.equal(got[0].heart_rate._spo2, undefined);
});
