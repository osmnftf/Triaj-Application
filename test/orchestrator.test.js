const test = require("node:test");
const assert = require("node:assert/strict");
const { runTriage } = require("../services/gateway/orchestrator");

test("kalitesiz ölçüm tekrar ölçüm ister", () => {
  assert.equal(runTriage({quality: 20, heartRate: 80, spo2: 98}).decision, "remeasure");
});
test("kırmızı bayrak diğer normal koşullardan önce gelir", () => {
  assert.equal(runTriage({quality: 90, heartRate: 80, spo2: 98, redFlag: true}).decision, "seek_care");
});
test("normal eşiklerde normal çıktısı", () => {
  assert.equal(runTriage({quality: 90, heartRate: 80, spo2: 98}).decision, "normal");
});

const {
  DECISION_TO_DB, DECISION_FROM_DB, isAnalysisResult, analysisToAgentRequest, fallbackTriage, qualityGateTriage
} = require("../services/gateway/orchestrator");

const analysis = (status, hr = 72.3, spo2 = 97) => ({
  schema_version: "1.0",
  quality: { status, message: null, reasons: status === "retry" ? [{ code: "motion" }] : [] },
  vitals: { heart_rate: { value: hr }, spo2: { value: spo2 }, skin_temperature: { value: 33.1 } }
});

test("triyaj etiketleri DB koduna birebir eşlenir", () => {
  assert.deepEqual(Object.keys(DECISION_TO_DB), ["normal", "izle", "doktora başvurun", "tekrar ölçün"]);
  for (const [tr, code] of Object.entries(DECISION_TO_DB)) assert.equal(DECISION_FROM_DB[code], tr);
});
test("analiz sonucu eski gövdeden ayırt edilir", () => {
  assert.ok(isAnalysisResult(analysis("ok")));
  assert.ok(!isAnalysisResult({ quality: 90, heartRate: 80, spo2: 98 }));
});
test("ajana deri sıcaklığı gönderilmez", () => {
  const r = analysisToAgentRequest(analysis("degraded"), { sessionId: "u", analysisId: 3 });
  assert.deepEqual(r, { oturum_id: "u", analiz_id: 3, quality_status: "degraded", metrics: { nabiz: 72.3, spo2: 97 } });
});
test("ajan yoksa yerel kurallar şablon etiketi döndürür", () => {
  assert.equal(fallbackTriage(analysis("ok")).sonuc, "normal");
  assert.equal(fallbackTriage(analysis("ok", 72, 92)).sonuc, "izle");
  assert.equal(fallbackTriage(analysis("ok")).kaynak, "gateway_fallback");
});
test("ajan yokken yedek kurallar ajanın kural motoruyla aynı kararı verir", () => {
  // Aynı tabloyu Python tarafı da sınar: health_proto/tests/test_rule_floor.py
  const cases = require("../health_proto/tests/fixtures/triage_cases.json");
  for (const c of cases) assert.equal(fallbackTriage(analysis("ok", c.nabiz, c.spo2)).sonuc, c.sonuc, JSON.stringify(c));
});
test("ajan yokken kırmızı bayrak kuralı kaydedilir, değer yoksa yorum yapılmaz", () => {
  assert.deepEqual(fallbackTriage(analysis("ok", 72, 86)).tetiklenen_kurallar, ["SPO2_CRITICAL_LOW"]);
  assert.equal(fallbackTriage(analysis("ok", null, null)).sonuc, "tekrar ölçün");
});
test("retry kalite kapısında kalır", () => {
  const t = qualityGateTriage(analysis("retry"));
  assert.equal(t.sonuc, "tekrar ölçün");
  assert.deepEqual(t.tetiklenen_kurallar, ["motion"]);
});
