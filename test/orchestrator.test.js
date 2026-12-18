const test = require("node:test");
const assert = require("node:assert/strict");
const { runTriage } = require("../src/gateway/orchestrator");

test("kalitesiz ölçüm tekrar ölçüm ister", () => {
  assert.equal(runTriage({quality: 20, heartRate: 80, spo2: 98}).decision, "remeasure");
});
test("kırmızı bayrak diğer normal koşullardan önce gelir", () => {
  assert.equal(runTriage({quality: 90, heartRate: 80, spo2: 98, redFlag: true}).decision, "seek_care");
});
test("normal eşiklerde normal çıktısı", () => {
  assert.equal(runTriage({quality: 90, heartRate: 80, spo2: 98}).decision, "normal");
});
