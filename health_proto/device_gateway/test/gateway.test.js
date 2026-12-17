import assert from 'node:assert/strict';
import net from 'node:net';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { FrameType, encodeFrame, encodeJson } from '../src/frames.js';
import { Gateway } from '../src/gateway.js';
import { JsonlSink, MemorySink } from '../src/sinks.js';
import { openSource } from '../src/sources.js';

const hello = { device: 'health_node', fw: '0.1.0', ppg_fs: 100, imu_fs: 50, audio_fs: 8000, frame_ms: 250,
  sensors: { max30102: true } };
const sensors = (seq, extra = {}) => encodeJson(FrameType.SENSORS, {
  t: (seq + 1) * 250, seq, ppg: { ir: [1, 2], red: [3, 4] },
  imu: { ax: [0], ay: [0], az: [1], gx: [0], gy: [0], gz: [0] }, temp_c: 33.5, ...extra,
});

test('çerçeveler mesaja çevrilir, seq boşluğu ve yeniden başlama sayılır', async () => {
  const sink = new MemorySink();
  const gw = new Gateway(sink, { sessionId: '42', now: () => 1000 });
  await gw.push(Buffer.concat([
    encodeJson(FrameType.HELLO, hello), sensors(0), sensors(3, { temp_c: null }), sensors(0),
    encodeFrame(FrameType.AUDIO, Buffer.alloc(1024)), encodeFrame(FrameType.RADAR, Buffer.from([9])),
    encodeFrame(FrameType.SENSORS, Buffer.from('{bozuk')),
  ]));
  const kinds = sink.messages.map((m) => m.kind);
  assert.deepEqual(kinds, ['device_info', 'sensor_batch', 'sensor_batch', 'sensor_batch', 'audio_chunk', 'radar_chunk']);
  const [info, s0, s3] = sink.messages;
  assert.equal(info.audio_fs, 8000);
  assert.deepEqual(s0.ppg_ir, [1, 2]);
  assert.deepEqual(s0.accel_z, [1]);
  assert.equal(s0.session_id, '42');
  assert.equal(s0.host_ts_ms, 1000);
  assert.equal(s3.temp_c, null);
  assert.equal(sink.messages[4].sample_rate, 8000, 'ses örnekleme hızı HELLO\'dan alınır');
  const sum = gw.summary();
  assert.equal(sum.seq_gaps, 2);
  assert.equal(sum.device_restarts, 1);
  assert.equal(sum.json_errors, 1);
  assert.equal(sum.frames.SENSORS, 3);
});

test('JSONL sink: ikili alanlar base64, --no-audio sesi atlar', async () => {
  const lines = [];
  const out = new PassThrough();
  out.on('data', (d) => lines.push(...d.toString().trim().split('\n')));
  const gw = new Gateway(new JsonlSink(out), { now: () => 0 });
  await gw.push(encodeFrame(FrameType.AUDIO, Buffer.from([1, 0, 255, 255])));
  const quiet = new Gateway(new JsonlSink(out, { includeAudio: false }));
  await quiet.push(encodeFrame(FrameType.AUDIO, Buffer.alloc(4)));
  await new Promise((r) => setImmediate(r));
  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(lines[0]).pcm16le, Buffer.from([1, 0, 255, 255]).toString('base64'));
});

test('TCP kaynağından uçtan uca (simülatör yerine sahte sunucu)', async () => {
  const payload = Buffer.concat([encodeJson(FrameType.HELLO, hello), sensors(0), sensors(1)]);
  const server = net.createServer((c) => {
    c.write(payload.subarray(0, 10));
    setTimeout(() => c.end(payload.subarray(10)), 20);   // parçalı gönderim
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const sink = new MemorySink();
  const gw = new Gateway(sink);
  await gw.run(await openSource(`socket://127.0.0.1:${port}`));
  server.close();
  assert.deepEqual(sink.messages.map((m) => m.seq ?? m.kind), ['device_info', 0, 1]);
});
