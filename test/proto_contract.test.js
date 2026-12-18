// A–B gRPC sözleşme testi: A'nın cihaz geçidinin ürettiği istekler B'nin gerçek gRPC sunucusuna gider,
// sunucunun DB'ye yazacağı değerler kontrol edilir. DB yerine sahte `services/db` kullanılır (gerçek DB: db.test.js).
// Geçit ESM ve kendi node_modules'unu kullanır: önce `cd health_proto/device_gateway && npm ci`.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const protoLoader = require("@grpc/proto-loader");
const grpc = require("@grpc/grpc-js");

const ROOT = path.join(__dirname, "..");
const GATEWAY = path.join(ROOT, "health_proto", "device_gateway");
const SESSION = "0b0f6c1e-1111-4222-8333-444455556666";

// services/db yerine INSERT parametrelerini toplayan sahte modül
const inserts = [];
require.cache[require.resolve("../services/db")] = {
  exports: {
    query: async (sql, params) => {
      inserts.push(params);
      return { rows: [{ id: inserts.length }] };
    }
  }
};
const B = require("../services/grpc/server");
const importGateway = (rel) => import(pathToFileURL(path.join(GATEWAY, rel)).href);

// Sütun sırası services/grpc/server.js'teki INSERT ile aynı
const row = (p) => ({ session_id: p[0], ts: p[1], heart_rate_bpm: p[2], spo2: p[3], temperature_c: p[4],
  audio_rms: p[5], motion_x: p[6], motion_y: p[7], motion_z: p[8] });

test("iki proto aynı süreçte yüklenir (paket adları çakışmaz)", () => {
  const def = protoLoader.loadSync(
    [path.join(ROOT, "proto/sensor.proto"), path.join(ROOT, "proto/sensor_raw.proto")], { keepCase: true });
  assert.ok(def["iot.sensors.SensorIngest"], "B: SensorIngest");
  assert.ok(def["iot.sensors.raw.SensorService"], "A: ham akış");
});

test("geçit ve B aynı sensor.proto dosyasını yükler", async () => {
  const { INGEST_PROTO } = await importGateway("src/ingest_sink.js");
  assert.equal(path.resolve(INGEST_PROTO), path.resolve(B.protoPath));
});

test("geçidin gönderdiği her alan B'nin SensorData'sında var (bilinmeyen alan sessizce düşmez)", async () => {
  const { windowToRequests } = await importGateway("src/ingest_sink.js");
  const { analysisToRequests } = await importGateway("tools/store_analysis.js");
  const def = protoLoader.loadSync(B.protoPath, { keepCase: true });
  const fieldsOf = (name) => new Set(def[`iot.sensors.${name}`].type.field.map((f) => f.name));
  const sensorData = fieldsOf("SensorData");
  const nested = { heart_rate: fieldsOf("HeartRate"), audio: fieldsOf("AudioLevel"),
    temperature: fieldsOf("Temperature"), motion: fieldsOf("Motion") };

  const pcm = Buffer.alloc(8);
  pcm.writeInt16LE(16384, 0);
  const reqs = [
    ...windowToRequests({ endMs: 5000, ax: [0, 1], ay: [0, 0], az: [1, 1], temp: [33], pcm: [pcm], audioFs: 16000 },
      { sessionId: SESSION, subjectCode: "S900" }),
    ...analysisToRequests({ analyzed_at: "2026-12-18T10:00:00Z", quality: { status: "ok" },
      vitals: { heart_rate: { value: 72 }, spo2: { value: 97 }, skin_temperature: { value: 33.5 } } },
      { sessionId: SESSION, subjectCode: "S900" }).requests
  ];
  const payloads = new Set();
  for (const r of reqs) {
    for (const [k, v] of Object.entries(r)) {
      assert.ok(sensorData.has(k), `SensorData.${k} proto'da yok`);
      if (nested[k]) {
        payloads.add(k);
        for (const f of Object.keys(v)) assert.ok(nested[k].has(f), `${k}.${f} proto'da yok`);
      }
    }
  }
  assert.deepEqual([...payloads].sort(), ["audio", "heart_rate", "motion", "temperature"], "oneof'un dört kolu da sınandı");
});

test("geçit (A) → B'nin gRPC sunucusu: değerler doğru sütunlara yazılır", async () => {
  const { IngestSink } = await importGateway("src/ingest_sink.js");
  const { analysisToRequests, storeRequests } = await importGateway("tools/store_analysis.js");
  const server = B.createServer();
  const port = await new Promise((resolve, reject) =>
    server.bindAsync("127.0.0.1:0", grpc.ServerCredentials.createInsecure(), (e, p) => (e ? reject(e) : resolve(p))));
  inserts.length = 0;
  try {
    const sink = new IngestSink(`127.0.0.1:${port}`, { sessionId: SESSION, subjectCode: "S900" });
    const t0 = 1_766_000_000_000;
    sink.write({ kind: "sensor_batch", host_ts_ms: t0, accel_x: [0, 1], accel_y: [0, 0], accel_z: [1, 1], temp_c: 33 });
    sink.write({ kind: "sensor_batch", host_ts_ms: t0 + 500, accel_x: [0.5], accel_y: [0], accel_z: [1], temp_c: 35 });
    await sink.close();
    assert.deepEqual(sink.stats(), { sent: 2, stored: 2, rejected: 0, errors: 0, dropped: 0 });

    const analysis = (spo2) => ({ analyzed_at: "2026-12-18T10:00:00Z", quality: { status: "ok" },
      vitals: { heart_rate: { value: 72 }, spo2: { value: spo2 }, skin_temperature: { value: null } } });
    const { requests } = analysisToRequests(analysis(97), { sessionId: SESSION });
    const { requests: noSpo2 } = analysisToRequests(analysis(null), { sessionId: SESSION });
    const replies = await storeRequests(`127.0.0.1:${port}`, [...requests, ...noSpo2]);
    assert.ok(replies.every((r) => r.success), JSON.stringify(replies));

    const rows = inserts.map(row);
    assert.equal(rows.length, 4);
    assert.ok(rows.every((r) => r.session_id === SESSION));
    assert.equal(rows[0].ts, t0 + 500, "timestamp_ms (string long) sayıya dönüyor");
    assert.deepEqual([rows[0].motion_x, rows[0].motion_y, rows[0].motion_z], [0.5, 0, 1]);
    assert.equal(rows[0].heart_rate_bpm, null);
    assert.equal(rows[1].temperature_c, 34, "sıcaklık medyanı");
    assert.deepEqual([rows[2].heart_rate_bpm, rows[2].spo2], [72, 97]);
    assert.deepEqual([rows[3].heart_rate_bpm, rows[3].spo2], [72, null], "SpO2 yoksa 0 değil NULL");
  } finally {
    await new Promise((r) => server.tryShutdown(r));
  }
});

test("B oturumsuz ve zaman damgasız isteği reddeder", async () => {
  const call = (request) => new Promise((resolve) => B.storeMeasurement({ request }, (e, r) => resolve(r)));
  assert.equal((await call({ session_id: "", timestamp_ms: "5", payload: "motion" })).success, false);
  assert.equal((await call({ session_id: SESSION, timestamp_ms: "0", payload: "motion" })).success, false);
});
