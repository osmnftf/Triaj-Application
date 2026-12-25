// B'nin veritabanı nesneleri ve servisleri GERÇEK PostgreSQL'e karşı. Ayrı, silinebilir bir test veritabanı ister:
//   TEST_DATABASE_URL=postgres://postgres:...@localhost:5432/health_proto_test npm test
// TEST_DATABASE_URL yoksa `npm test` bu testleri atlar ve "skipped" sayar; `npm run test:db` ise başarısız olur.
// Roller (app_role, analyst_role, admin_role) küme düzeyindedir: test sunucusundaki yetkileri de sıfırlar.
const test = require("node:test");
const assert = require("node:assert/strict");

const url = process.env.TEST_DATABASE_URL;
const REQUIRED = process.env.npm_lifecycle_event === "test:db" || process.env.CI === "true";
if (!url && REQUIRED) throw new Error("TEST_DATABASE_URL tanımlı değil; DB testleri çalıştırılamadı");
const skip = url ? false : "TEST_DATABASE_URL tanımlı değil (DB testleri çalışmadı)";

let db, initDb, checkGrants, storeMeasurement, soap;
if (url) {
  process.env.DATABASE_URL = url;      // services/db bunu okur; dotenv var olan değeri ezmez
  db = require("../services/db");
  ({ initDb } = require("../scripts/init-db"));
  ({ checkGrants } = require("../scripts/check-grants"));
  ({ storeMeasurement } = require("../services/grpc/server"));
  soap = require("../services/soap/server");
}

test.after(async () => { if (db) await db.pool.end(); });

const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const grpcStore = (request) => new Promise((resolve) => storeMeasurement({ request }, (e, r) => resolve(r)));

test("şema ve nesneler iki kez üst üste kurulur", { skip }, async () => {
  await initDb({ log: () => {} });
  await initDb({ demo: true, log: () => {} });
  const n = await one(`SELECT count(*)::int AS n FROM information_schema.tables
    WHERE table_schema='public' AND table_type='BASE TABLE'`);
  assert.ok(n.n >= 9, `tablo sayısı ${n.n}`);
});

test("yetkiler beklenen matrisle aynı (grants_expected.json)", { skip }, async () => {
  const { diffs, probes } = await checkGrants();
  assert.deepEqual(diffs, []);
  assert.deepEqual(probes, []);
});

test("demo yeniden kurulunca mevcut boş oturuma örnek ölçüm eklenmez", { skip }, async () => {
  const { sessionId } = await soap.service.SessionService.SessionPort.StartSession(
    { subjectCode: "S001", deviceCode: "DEV-DEMO", consentGiven: "true" });
  await initDb({ demo: true, log: () => {} });
  const row = await one("SELECT count(*)::int AS n FROM measurement WHERE session_id=$1", [sessionId]);
  assert.equal(row.n, 0);
});

test("eski teslim (ZIP) yetkisi canlıda kalırsa kontrol yakalar, db:init temizler", { skip }, async () => {
  // ZIP'teki 002 dosyası analiste üç view veriyordu; ikisi subject_code içerir.
  await db.query("GRANT SELECT ON vw_analyst_masked, vw_session_summary, vw_triage_history TO analyst_role");
  const { diffs, probes } = await checkGrants();
  assert.deepEqual(diffs.map((d) => `${d.role}.${d.object}`).sort(),
    ["analyst_role.vw_session_summary", "analyst_role.vw_triage_history"]);
  assert.equal(probes.length, 1, "analist subject_code içeren view'u okuyabildi");
  await initDb({ log: () => {} });
  assert.deepEqual((await checkGrants()).diffs, []);
});

test("SOAP: onamlı oturum açılır, GetSession döner", { skip }, async () => {
  const port = soap.service.SessionService.SessionPort;
  const s = await port.StartSession({ subjectCode: "S990", deviceCode: "DEV-TEST", consentGiven: "true" });
  assert.match(s.sessionId, /^[0-9a-f-]{36}$/);
  const g = await port.GetSession({ sessionId: s.sessionId });
  assert.equal(g.subjectCode, "S990");
});

test("gRPC → measurement: SpO2'siz nabız NULL, kapsam dışı değer CHECK ile reddedilir", { skip }, async () => {
  const s = await soap.service.SessionService.SessionPort.StartSession(
    { subjectCode: "S991", deviceCode: "DEV-TEST", consentGiven: "true" });
  const base = { subject_code: "S991", session_id: s.sessionId, timestamp_ms: String(Date.now()) };
  const ok = await grpcStore({ ...base, payload: "heart_rate", heart_rate: { bpm: 72, spo2: 0 } });
  assert.ok(ok.success, ok.message);
  const m = await one("SELECT heart_rate_bpm, spo2 FROM measurement WHERE id=$1", [ok.measurement_id]);
  assert.equal(Number(m.heart_rate_bpm), 72);
  assert.equal(m.spo2, null);
  const bad = await grpcStore({ ...base, payload: "temperature", temperature: { celsius: 80 } });
  assert.equal(bad.success, false);
  const missing = await grpcStore({ ...base, session_id: "00000000-0000-0000-0000-000000000000",
    payload: "motion", motion: { ax: 0, ay: 0, az: 1 } });
  assert.equal(missing.success, false, "olmayan oturum FK ile reddedilir");
});

test("prosedürler: onamsız oturum ve geçersiz triyaj kararı reddedilir", { skip }, async () => {
  await db.query("INSERT INTO participant(subject_code) VALUES('S992') ON CONFLICT DO NOTHING");
  await assert.rejects(db.query("CALL sp_start_session('S992','DEV-TEST',NULL)"));
  const s = await soap.service.SessionService.SessionPort.StartSession(
    { subjectCode: "S993", deviceCode: "DEV-TEST", consentGiven: "true" });
  await assert.rejects(db.query("CALL sp_save_triage($1,'teshis','x')", [s.sessionId]), /Geçersiz/);
  await db.query("CALL sp_save_triage($1,'monitor','x','rule_engine')", [s.sessionId]);
  const t = await one("SELECT decision, source FROM triage_result WHERE session_id=$1", [s.sessionId]);
  assert.deepEqual(t, { decision: "monitor", source: "rule_engine" });
});

test("uygulama rolü servislerin yaptığı yazmaları yapabilir", { skip }, async () => {
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL ROLE app_role");
    const s = await client.query(`INSERT INTO participant(subject_code) VALUES('S994')
      ON CONFLICT(subject_code) DO UPDATE SET subject_code=EXCLUDED.subject_code RETURNING id`);
    assert.ok(s.rows[0].id);
    await client.query("SELECT * FROM vw_live_session LIMIT 1");
    await assert.rejects(client.query("DELETE FROM participant WHERE subject_code='S994'"), /permission denied/);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

test("vw_analyst_masked: oturum başına tek satır, her değer kendi son dolu satırından, kimlik yok", { skip }, async () => {
  const s = await soap.service.SessionService.SessionPort.StartSession(
    { subjectCode: "S995", deviceCode: "DEV-TEST", consentGiven: "true" });
  const base = { subject_code: "S995", session_id: s.sessionId, timestamp_ms: String(Date.now()) };
  await grpcStore({ ...base, payload: "heart_rate", heart_rate: { bpm: 71, spo2: 96.5, _spo2: "spo2" } });
  await grpcStore({ ...base, timestamp_ms: String(Date.now() + 1000), payload: "temperature", temperature: { celsius: 33.2 } });
  const rows = (await db.query("SELECT * FROM vw_analyst_masked WHERE session_id=$1", [s.sessionId])).rows;
  assert.equal(rows.length, 1);
  assert.equal(Number(rows[0].heart_rate_bpm), 71);
  assert.equal(Number(rows[0].spo2), 96.5);
  assert.equal(Number(rows[0].temperature_c), 33.2);
  assert.equal(rows[0].participant, "MASKELI");
  assert.ok(!JSON.stringify(rows[0]).includes("S995"));
});

test("oturum seçimi: tamamlanmış kaydın değerleri, referansı ve geçmiş sayfaları", { skip }, async () => {
  const { app } = require("../services/gateway/server");
  const { sessionId } = await soap.service.SessionService.SessionPort.StartSession(
    { subjectCode: "S996", deviceCode: "DEV-TEST", consentGiven: "true" });
  await db.query("UPDATE session SET status='completed' WHERE id=$1", [sessionId]);
  await db.query("INSERT INTO measurement(session_id, measured_at, heart_rate_bpm) VALUES ($1,now(),74)", [sessionId]);
  await db.query("INSERT INTO reference_measurement(session_id, reference_heart_rate) VALUES ($1,75)", [sessionId]);
  await db.query(`INSERT INTO session(participant_id, device_id, consent_id, started_at)
                  SELECT participant_id, device_id, consent_id, now() FROM session, generate_series(1,20)
                  WHERE id=$1`, [sessionId]);
  const server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/sessions`;
  try {
    const result = await (await fetch(`${base}/${sessionId}/latest`)).json();
    assert.equal(result.oturum.oturum_id, sessionId);
    assert.equal(result.oturum.durum, "completed");
    assert.equal(result.olcum.nabiz, 74);
    assert.equal(result.olcum.spo2, null);
    assert.equal(result.oturum.referans_kiyas[0].referans_deger, 75);
    assert.equal(result.gecmis_oturumlar.length, 20);
    const next = await (await fetch(`${base}?before=${result.sonraki_sayfa}`)).json();
    assert.equal(next.gecmis_oturumlar[0].oturum_id, sessionId);
    const ids = [...result.gecmis_oturumlar, ...next.gecmis_oturumlar].map(s => s.oturum_id);
    assert.equal(new Set(ids).size, ids.length);

    const post = body => fetch(`http://127.0.0.1:${server.address().port}/api/triage/${sessionId}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
    });
    assert.equal((await post({})).status, 400, "eksik ölçümle SQL analizi yapılmaz");
    await db.query("INSERT INTO measurement(session_id,measured_at,spo2) VALUES ($1,now(),98)", [sessionId]);
    const saved = await post({});
    assert.equal(saved.status, 201);
    assert.equal((await saved.json()).quality_score, 100);
    const updated = await (await fetch(`${base}/${sessionId}/latest`)).json();
    assert.equal(updated.analiz_sonucu.kalite_skoru, null, "SQL puanı sinyal kalitesi olarak gösterilmez");
    assert.equal(updated.triyaj_sonucu.sonuc, "normal");
    await db.query("INSERT INTO measurement(session_id,measured_at,spo2) VALUES ($1,now(),86)", [sessionId]);
    const low = await (await post({})).json();
    assert.equal(low.quality_score, 50);
    assert.equal(low.karar_kodu, "seek_care", "SQL puanı kırmızı bayrağı bastırmamalı");
    const flagged = await (await fetch(`${base}/${sessionId}/latest`)).json();
    assert.equal(flagged.triyaj_sonucu.sonuc, "doktora başvurun");
    assert.equal(flagged.analiz_sonucu.kalite_skoru, null);
    assert.equal((await post({ quality: 90, heartRate: 74, spo2: 98 })).status, 201);
    const retry = await post({ schema_version: "1.0", quality: { status: "retry" }, vitals: {} });
    assert.equal((await retry.json()).sonuc, "tekrar ölçün");
    assert.equal((await post({})).status, 400, "SQL skoru sinyal analizini değiştiremez");
    const latest = await (await fetch(`${base}/${sessionId}/latest`)).json();
    assert.equal(latest.analiz_sonucu.kalite_skoru, 0);
    assert.equal(latest.triyaj_sonucu.sonuc, "tekrar ölçün");
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
