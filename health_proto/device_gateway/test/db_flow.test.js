// Geçidin B'nin gerçek servisleri ve PostgreSQL ile akışı: SOAP StartSession (--soap) → gRPC StoreMeasurement
// (store_analysis.js) → reference_measurement (store_reference.js) → vw_reference_difference.
// TEST_DATABASE_URL yoksa atlanır (kökteki test/db.test.js ile aynı, silinebilir test DB'si). CI bunu
// PostgreSQL 16 ile çalıştırır; kökte `npm ci` yapılmış olmalı (B'nin servisleri oradan yüklenir).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import pg from 'pg';
import { startSession, getSession } from '../src/soap_session.js';
import { analysisToRequests, storeRequests } from '../tools/store_analysis.js';
import { insertReference, referenceReport, referenceRow } from '../tools/store_reference.js';

const url = process.env.TEST_DATABASE_URL;
const skip = url ? false : 'TEST_DATABASE_URL tanımlı değil (DB akış testi çalışmadı)';

let root, soapServer, grpcServer, soapUrl, grpcAddr, pool;

test.before(async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;   // B'nin services/db.js'i bunu okur
  const require = createRequire(new URL('../../../package.json', import.meta.url));
  root = {
    db: require('./services/db'),
    initDb: require('./scripts/init-db').initDb,
    soap: require('./services/soap/server'),
    grpc: require('./services/grpc/server'),
    // B'nin sunucusu kökteki @grpc/grpc-js'i kullanır; kimlik bilgisi de oradan gelmeli (iki kopya instanceof'ta uyuşmaz)
    grpcLib: require('@grpc/grpc-js'),
  };
  await root.initDb({ demo: true, log: () => {} });
  soapServer = await root.soap.start(0);
  soapUrl = `http://127.0.0.1:${soapServer.address().port}/session`;
  grpcServer = root.grpc.createServer();
  const port = await new Promise((res, rej) => grpcServer.bindAsync('127.0.0.1:0', root.grpcLib.ServerCredentials.createInsecure(),
    (e, p) => (e ? rej(e) : res(p))));
  grpcAddr = `127.0.0.1:${port}`;
  pool = new pg.Pool({ connectionString: url });
});

test.after(async () => {
  if (!url) return;
  soapServer?.close();
  if (grpcServer) await new Promise((r) => grpcServer.tryShutdown(r));
  await pool?.end();
  await root.db.pool.end();
});

test('SOAP oturumu → gRPC ölçüm → referans → fark view\'u', { skip }, async () => {
  await assert.rejects(startSession(soapUrl, { subjectCode: 'S980', deviceCode: 'sim', consentGiven: false }), /Onam/);

  const s = await startSession(soapUrl, { subjectCode: 'S980', deviceCode: 'health_node-sim', consentGiven: true });
  assert.match(s.sessionId, /^[0-9a-f-]{36}$/);
  assert.equal((await getSession(soapUrl, s.sessionId)).subjectCode, 'S980');

  const ts = Date.parse('2026-12-19T10:00:00Z');
  const analysis = { quality: { status: 'ok', reasons: [] },
    vitals: { heart_rate: { value: 72 }, spo2: { value: 97 }, skin_temperature: { value: 33.1 } } };
  const { requests } = analysisToRequests(analysis, { sessionId: s.sessionId, subjectCode: 'S980', timestampMs: ts });
  const replies = await storeRequests(grpcAddr, requests);
  assert.ok(replies.every((r) => r.success), JSON.stringify(replies));

  // Uygulama rolü yeter (araç bunu varsayar): reference_measurement INSERT + view SELECT
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE app_role');
    await insertReference(client, referenceRow({ sessionId: s.sessionId, hr: 70, spo2: 96, temp: 36.6,
      at: '2026-12-19T10:00:05Z' }));
    const rep = await referenceReport(client, s.sessionId);
    await client.query('COMMIT');
    assert.equal(rep.references.length, 1);
    assert.equal(rep.difference.hr_n, 1);
    assert.equal(Number(rep.difference.hr_mean_abs_diff), 2);   // fn_reference_deviation(72, 70)
    assert.equal(Number(rep.difference.spo2_mean_abs_diff), 1);
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
});

test('olmayan oturuma referans FK ile reddedilir', { skip }, async () => {
  await assert.rejects(insertReference(pool, referenceRow({ sessionId: '00000000-0000-0000-0000-000000000000', hr: 70 })),
    /foreign key/);
});
