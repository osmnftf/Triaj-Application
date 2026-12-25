// Hafta 4-6: ölçüm -> kalite kapısı -> basit kural -> kayıt.
// Bu prototip teşhis koymaz; düşük kaliteli ölçümde yorum üretmez.
// Eşikler ajanın kural motoruyla (health_proto/agent/rule_engine.py) aynıdır; iki taraf da
// health_proto/tests/fixtures/triage_cases.json ile sınanır, biri değişirse öbürü de değişmelidir.
function runTriage({ quality, heartRate, spo2, redFlag = false }) {
  if (Number(quality) < 60) {
    return { decision: "remeasure", reason: "Ölçüm kalitesi yetersiz; lütfen tekrar ölçün.", rules: ["QUALITY_BELOW_THRESHOLD"] };
  }
  // Ölçülmeyen değer (null/undefined) kurala girmez; Number(null) = 0 olduğu için ayrıca ayıklanır.
  const hr = heartRate == null ? NaN : Number(heartRate);
  const ox = spo2 == null ? NaN : Number(spo2);

  const red = [];
  if (ox < 90) red.push("SPO2_CRITICAL_LOW");
  if (hr > 130) red.push("HR_CRITICAL_HIGH");
  if (hr < 45) red.push("HR_CRITICAL_LOW");
  if (redFlag || red.length) {
    return { decision: "seek_care", reason: "Kırmızı bayrak kuralı tetiklendi; sağlık uzmanına başvurun.", rules: red };
  }
  if (Number.isNaN(hr) && Number.isNaN(ox)) {
    return { decision: "remeasure", reason: "Nabız ve SpO2 değeri yok; lütfen tekrar ölçün.", rules: ["VITALS_MISSING"] };
  }
  const watch = [];
  if (ox < 95) watch.push("SPO2_BORDERLINE");
  if (hr > 100 || hr < 55) watch.push("HR_BORDERLINE");
  if (watch.length) {
    return { decision: "monitor", reason: "Değerler izlem gerektirebilir; tekrar ölçüm ve uzman görüşü değerlendirilmelidir.", rules: watch };
  }
  return { decision: "normal", reason: "Girilen ölçüm eşikleri içinde; bu sonuç teşhis değildir.", rules: [] };
}

// Hafta 8: triyaj çıktı şablonu (C) Türkçe etiket kullanır, DB (triage_result.decision) İngilizce kod.
// Eşleme tek yerde tutulur (bkz. health_proto/docs/decisions.md).
const DECISION_TO_DB = { "normal": "normal", "izle": "monitor", "doktora başvurun": "seek_care", "tekrar ölçün": "remeasure" };
const DECISION_FROM_DB = Object.fromEntries(Object.entries(DECISION_TO_DB).map(([tr, db]) => [db, tr]));

// Analiz sonucu (A, analysis_result v1.0) quality.status -> DB quality_label
const QUALITY_LABEL = { ok: "good", degraded: "good", retry: "poor" };
// quality.status -> ajanın / arayüzün 0-1 kalite skoru. Ölçülmüş skor değil, sabit eşleme; DB'deki
// quality_score NULL kalır. Aynı tablo agent/server.py içinde de var.
const QUALITY_STATUS_SCORE = { ok: 1.0, degraded: 0.7, retry: 0.0 };

function isAnalysisResult(body) {
  return Boolean(body && body.schema_version && body.quality && body.vitals);
}

// Ajanın POST /api/triage gövdesi. Deri sıcaklığı vücut sıcaklığı değildir; ateş kuralına girmesin
// diye ajana gönderilmez (analysis_result.md, madde 4).
function analysisToAgentRequest(analysis, { sessionId, analysisId }) {
  const v = analysis.vitals || {};
  return {
    oturum_id: sessionId,
    analiz_id: analysisId,
    quality_status: analysis.quality.status,
    metrics: { nabiz: v.heart_rate?.value ?? null, spo2: v.spo2?.value ?? null }
  };
}

// Ajan servisine ulaşılamazsa: kalite kapısı yine uygulanır, sonra yerel kurallar.
function fallbackTriage(analysis) {
  const v = analysis.vitals || {};
  const r = runTriage({
    quality: QUALITY_STATUS_SCORE[analysis.quality.status] * 100,
    heartRate: v.heart_rate?.value,
    spo2: v.spo2?.value
  });
  return { sonuc: DECISION_FROM_DB[r.decision], gerekce: r.reason, kaynak: "gateway_fallback", tetiklenen_kurallar: r.rules };
}

function qualityGateTriage(analysis) {
  const codes = (analysis.quality.reasons || []).map((r) => r.code).filter(Boolean);
  return {
    sonuc: "tekrar ölçün",
    gerekce: analysis.quality.message || "Ölçüm kalitesi yetersiz (hareket veya zayıf sinyal). Lütfen sabit durarak tekrar ölçün.",
    kaynak: "quality_gate",
    tetiklenen_kurallar: codes.length ? codes : ["QUALITY_RETRY"]
  };
}

module.exports = {
  runTriage, DECISION_TO_DB, DECISION_FROM_DB, QUALITY_LABEL, QUALITY_STATUS_SCORE,
  isAnalysisResult, analysisToAgentRequest, fallbackTriage, qualityGateTriage
};
