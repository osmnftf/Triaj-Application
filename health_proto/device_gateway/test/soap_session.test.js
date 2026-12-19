import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { envelope, parseResponse, startSession, getSession } from '../src/soap_session.js';
import { checkSessionId, insertReference, referenceRow } from '../tools/store_reference.js';

const SESSION = '0b0f6c1e-1111-4222-8333-444455556666';

// Sahte SOAP sunucusu: gelen gövdeyi saklar, node-soap'un yanıt biçimine benzer zarf döndürür.
async function mockSoap(respond) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push({ action: req.headers.soapaction, body });
      const { status = 200, xml } = respond(body);
      res.writeHead(status, { 'Content-Type': 'text/xml' });
      res.end(xml);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}/session`, seen, close: () => server.close() };
}

const ok = (inner) => '<?xml version="1.0"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"'
  + ` xmlns:tns="http://example.org/health/session"><soap:Body>${inner}</soap:Body></soap:Envelope>`;

test('zarf WSDL sırasıyla alanları taşır ve XML kaçışı yapar', () => {
  const x = envelope('StartSession', { subjectCode: 'S<1>&', consentGiven: 'true', deviceCode: 'd' });
  assert.match(x, /<tns:StartSessionRequest><subjectCode>S&lt;1&gt;&amp;<\/subjectCode><consentGiven>true<\/consentGiven><deviceCode>d<\/deviceCode><\/tns:StartSessionRequest>/);
});

test('yanıt okunur (ön ekli/eksiz), Fault hataya döner', () => {
  assert.deepEqual(parseResponse('<tns:sessionId>abc</tns:sessionId><status>active</status>', ['sessionId', 'status']),
    { sessionId: 'abc', status: 'active' });
  assert.throws(() => parseResponse(ok('<soap:Fault><faultcode>s</faultcode><faultstring>Onam yok</faultstring></soap:Fault>'), []),
    /Onam yok/);
});

test('onamsız StartSession servise hiç gitmez', async () => {
  const srv = await mockSoap(() => ({ xml: '' }));
  try {
    await assert.rejects(startSession(srv.url, { subjectCode: 'S900', deviceCode: 'd', consentGiven: false }), /Onam/);
    await assert.rejects(startSession(srv.url, { subjectCode: '', deviceCode: 'd', consentGiven: true }), /anonim kod/);
    assert.equal(srv.seen.length, 0);
  } finally { srv.close(); }
});

test('StartSession ve GetSession: istek eylemi, dönen UUID', async () => {
  const srv = await mockSoap((body) => (body.includes('StartSessionRequest')
    ? { xml: ok(`<tns:StartSessionResponse><tns:sessionId>${SESSION}</tns:sessionId><tns:status>active</tns:status></tns:StartSessionResponse>`) }
    : { xml: ok(`<tns:GetSessionResponse><tns:sessionId>${SESSION}</tns:sessionId><tns:subjectCode>S900</tns:subjectCode>`
      + '<tns:status>active</tns:status><tns:startedAt>2026-12-19T10:00:00.000Z</tns:startedAt></tns:GetSessionResponse>') }));
  try {
    const r = await startSession(srv.url, { subjectCode: 'S900', deviceCode: 'health_node', consentGiven: true });
    assert.deepEqual(r, { sessionId: SESSION, status: 'active' });
    assert.equal(srv.seen[0].action, '"StartSession"');
    assert.match(srv.seen[0].body, /<consentGiven>true<\/consentGiven>/);
    const g = await getSession(srv.url, SESSION);
    assert.equal(g.subjectCode, 'S900');
  } finally { srv.close(); }
});

test('servis Fault (HTTP 500) döndürürse mesajı iletilir', async () => {
  // node-soap'un B'nin servisinden döndürdüğü gerçek biçim (SOAP 1.2 Reason/Text)
  const srv = await mockSoap(() => ({ status: 500,
    xml: ok('<soap:Fault><soap:Code><soap:Value>SOAP-ENV:Server</soap:Value></soap:Code>'
      + '<soap:Reason><soap:Text>Error: Onam olmadan oturum açılamaz</soap:Text></soap:Reason></soap:Fault>') }));
  try {
    await assert.rejects(startSession(srv.url, { subjectCode: 'S900', deviceCode: 'd', consentGiven: true }),
      /SOAP hatası: Onam olmadan/);
  } finally { srv.close(); }
});

test('referenceRow: aralık, birim hatası ve boş girdi reddedilir', () => {
  assert.deepEqual(referenceRow({ sessionId: SESSION, hr: 72, spo2: 97 }),
    { session_id: SESSION, reference_heart_rate: 72, reference_spo2: 97, reference_temperature: null });
  assert.throws(() => referenceRow({ sessionId: SESSION, temp: 98.6 }), /reference_temperature = 98.6/);   // °F
  assert.throws(() => referenceRow({ sessionId: SESSION, spo2: Number('x') }), /reference_spo2/);
  assert.throws(() => referenceRow({ sessionId: SESSION }), /en az biri/);
  assert.throws(() => checkSessionId('12'), /UUID/);
  assert.equal(referenceRow({ sessionId: SESSION, hr: 70, at: '2026-12-19T10:00:00+03:00' }).measured_at,
    '2026-12-19T07:00:00.000Z');
});

test('insertReference yalnızca dolu sütunları parametreli yazar', async () => {
  const calls = [];
  const db = { query: async (sql, params) => { calls.push({ sql, params }); return { rows: [{ id: '1', measured_at: new Date() }] }; } };
  await insertReference(db, referenceRow({ sessionId: SESSION, temp: 36.6 }));
  assert.match(calls[0].sql, /INSERT INTO reference_measurement\(session_id, reference_heart_rate, reference_spo2, reference_temperature\) VALUES \(\$1, \$2, \$3, \$4\)/);
  assert.deepEqual(calls[0].params, [SESSION, null, null, 36.6]);
});
