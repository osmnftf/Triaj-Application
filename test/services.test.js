// B'nin SOAP ve API geçidi servisleri, DB'siz (sahte services/db). Gerçek DB ile olanlar: db.test.js.
const test = require("node:test");
const assert = require("node:assert/strict");

const queries = [];
require.cache[require.resolve("../services/db")] = {
  exports: {
    query: async (sql, params) => { queries.push({ sql, params }); return { rowCount: 0, rows: [] }; },
    getClient: async () => { throw new Error("bu testte DB bağlantısı açılmamalı"); }
  }
};
const soap = require("../services/soap/server");
const { app } = require("../services/gateway/server");

async function withGateway(fn) {
  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  try { return await fn(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise((r) => server.close(r)); }
}

test("SOAP StartSession onamsız oturumu DB'ye gitmeden reddeder", async () => {
  const { StartSession } = soap.service.SessionService.SessionPort;
  await assert.rejects(StartSession({ subjectCode: "S900", deviceCode: "D", consentGiven: "false" }), /Onam/);
  await assert.rejects(StartSession({ subjectCode: "S900", deviceCode: "D" }), /Onam/);
});

test("SOAP WSDL'i çalışılan portu adres olarak verir", async () => {
  const server = await soap.start(0);
  try {
    const port = server.address().port;
    const wsdl = await (await fetch(`http://127.0.0.1:${port}/session?wsdl`)).text();
    assert.match(wsdl, new RegExp(`location="http://localhost:${port}/session"`));
  } finally { await new Promise((r) => server.close(r)); }
});

test("API geçidi: analist uçları rol ister, uygulama rolü 403 alır", () => withGateway(async (base) => {
  assert.equal((await fetch(`${base}/api/analyst/sessions`)).status, 403);
  assert.equal((await fetch(`${base}/api/analyst/sessions`, { headers: { "x-user-role": "analyst" } })).status, 200);
  const triage = await fetch(`${base}/api/triage/x`, { method: "POST", headers: { "x-user-role": "analyst" } });
  assert.equal(triage.status, 403, "analist triyaj yazamaz");
  assert.equal((await fetch(`${base}/api/sessions`, { headers: { "x-user-role": "analyst" } })).status, 403);
  assert.equal((await fetch(`${base}/api/sessions?before=123`)).status, 400);
}));

test("API geçidi: bilinmeyen kalite durumu 400, olmayan oturum 404", () => withGateway(async (base) => {
  const post = (body) => fetch(`${base}/api/triage/00000000-0000-0000-0000-000000000000`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const bad = await post({ schema_version: "1.0", quality: { status: "bilinmiyor" }, vitals: {} });
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).error, /quality.status/);
  assert.equal((await fetch(`${base}/api/triage/x`, { method: "POST" })).status, 400);
  assert.equal((await fetch(`${base}/api/sessions/yok`)).status, 404);
  assert.equal((await fetch(`${base}/api/sessions/yok/latest`)).status, 404);
}));

test("hazır API: koordinatsız istek dış servise gitmeden 400", () => withGateway(async (base) => {
  assert.equal((await fetch(`${base}/api/external/air-quality?latitude=abc`)).status, 400);
}));
