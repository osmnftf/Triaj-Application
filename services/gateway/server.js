require("dotenv").config();
const express = require("express");
const axios = require("axios");
const db = require("../db");
const {
  runTriage, DECISION_TO_DB, DECISION_FROM_DB, QUALITY_LABEL, QUALITY_STATUS_SCORE,
  isAnalysisResult, analysisToAgentRequest, fallbackTriage, qualityGateTriage
} = require("./orchestrator");

const AGENT_URL = process.env.AGENT_URL || "http://127.0.0.1:8002/api/triage";

const app = express();
app.use(express.json());

function requireRole(...allowed) {
  return (req,res,next) => {
    const role = (req.header("x-user-role") || "app").toLowerCase();
    if (!allowed.includes(role)) return res.status(403).json({ error: "Bu işlem için yetkiniz yok" });
    req.userRole = role; next();
  };
}

app.get("/health", (req,res) => res.json({ status: "ok", service: "api-gateway" }));

const isValidUUID = value => typeof value === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
function score(row) {
  // fn_quality_score yalnızca nabız ve SpO2 aralığını kontrol eder. Sinyal kalitesi değildir.
  if (row.summary?.quality_source === "fn_quality_score") return null;
  return QUALITY_STATUS_SCORE[row.summary?.quality?.status] ??
    (row.quality_score == null ? null : Number(row.quality_score) / 100);
}
const toUtc = (d) => (d ? new Date(d).toISOString() : null);
const pageSize = 20;

// Aynı anda başlayan oturumları da atlamamak için tarihle birlikte kimliği kullan.
async function sessionPage(before = null) {
  const { rows } = await db.query(
    `SELECT s.id, p.subject_code, d.device_code, s.started_at, s.ended_at, s.status, t.decision, t.reason, a.summary, a.quality_score
     FROM (
       SELECT s.* FROM session s JOIN consent c ON c.id=s.consent_id AND c.consent_given
       WHERE ($1::uuid IS NULL OR (s.started_at,s.id) < (SELECT started_at,id FROM session WHERE id=$1))
       ORDER BY s.started_at DESC, s.id DESC LIMIT $2
     ) s JOIN participant p ON p.id=s.participant_id LEFT JOIN device d ON d.id=s.device_id
     LEFT JOIN LATERAL (SELECT decision, reason FROM triage_result WHERE session_id=s.id ORDER BY created_at DESC, id DESC LIMIT 1) t ON TRUE
     LEFT JOIN LATERAL (SELECT summary, quality_score FROM analysis_result WHERE session_id=s.id ORDER BY created_at DESC, id DESC LIMIT 1) a ON TRUE
     ORDER BY s.started_at DESC, s.id DESC`, [before, pageSize + 1]);
  return {
    gecmis_oturumlar: rows.slice(0, pageSize).map(h => ({
      oturum_id: h.id, anonim_kod: h.subject_code, cihaz_ad: h.device_code, baslangic: toUtc(h.started_at),
      durum: h.status, baslangic_zamani: toUtc(h.started_at), bitis_zamani: toUtc(h.ended_at),
      kalite_skoru: score(h), sonuc: h.decision ? DECISION_FROM_DB[h.decision] : null,
      gerekce: h.reason, referans_kiyas: []
    })),
    sonraki_sayfa: rows.length > pageSize ? rows[pageSize - 1].id : null
  };
}

app.get("/api/sessions", requireRole("app","admin"), async (req,res) => {
  const { before } = req.query;
  if (before != null && !isValidUUID(before)) {
    return res.status(400).json({ error: "Geçersiz sayfa" });
  }
  try {
    res.json(await sessionPage(before));
  } catch {
    res.status(500).json({ error: "Oturumlar yüklenemedi" });
  }
});

app.get("/api/sessions/:id", requireRole("app","admin"), async (req,res) => {
  if (!isValidUUID(req.params.id)) return res.status(404).json({ error: "Oturum bulunamadı" });
  try {
    const r = await db.query("SELECT * FROM vw_session_summary WHERE session_id=$1", [req.params.id]);
    if (!r.rowCount) return res.status(404).json({ error: "Oturum bulunamadı" });
    res.json(r.rows[0]);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

app.get("/api/analyst/sessions", requireRole("analyst","admin"), async (req,res) => {
  try {
    const r = await db.query("SELECT * FROM vw_analyst_masked ORDER BY measured_at DESC LIMIT 200");
    res.json(r.rows);
  } catch(e) { res.status(500).json({ error: e.message }); }
});

// B'nin kayıtlı ölçüm akışı. Analiz ve karar tek işlemde kaydedilir.
async function triageFromSession(sessionId, redFlag) {
  const client = await db.getClient();
  try {
    await client.query("BEGIN");
    const { rows: [row] } = await client.query(
      `SELECT m.heart_rate_bpm, m.spo2, fn_quality_score(m.spo2, m.heart_rate_bpm) AS quality_score,
              a.summary->'quality'->>'status' AS signal_status
       FROM session s JOIN consent c ON c.id=s.consent_id AND c.consent_given
       JOIN vw_analyst_masked m ON m.session_id=s.id
       LEFT JOIN LATERAL (SELECT summary FROM analysis_result WHERE session_id=s.id
                          ORDER BY created_at DESC, id DESC LIMIT 1) a ON TRUE
       WHERE s.id=$1 FOR UPDATE OF s`, [sessionId]
    );
    if (!row) throw new Error("Onamlı oturum bulunamadı.");
    if (row.quality_score == null) throw new Error("Kayıtlı nabız ve SpO2 ölçümü gerekli.");
    // Sinyal analizi bulunan oturumun kalite kapısını SQL örnek skoru ile değiştirme.
    if (row.signal_status) throw new Error("Bu oturum için güncel sinyal analizi gönderin.");
    const quality = Number(row.quality_score);
    const label = quality >= 100 ? "good" : "poor";
    const summary = { heart_rate: Number(row.heart_rate_bpm), spo2: Number(row.spo2), quality_source: "fn_quality_score" };
    const { rows: [analysis] } = await client.query(
      "INSERT INTO analysis_result(session_id, quality_score, quality_label, summary) VALUES ($1,$2,$3,$4) RETURNING id",
      [sessionId, quality, label, summary]
    );
    // SQL aralık puanı düşük diye kural motorunun kırmızı bayraklarını bastırma.
    const result = runTriage({ heartRate: summary.heart_rate, spo2: summary.spo2, redFlag });
    await client.query("CALL sp_save_triage($1,$2,$3,$4)", [sessionId, result.decision, result.reason, "rule_engine"]);
    await client.query("COMMIT");
    return {
      analysis_id: analysis.id, quality_score: quality, quality_score_c: quality / 100, quality_label: label,
      decision: DECISION_FROM_DB[result.decision], reason: result.reason, karar_kodu: result.decision
    };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

// Orkestrasyon: analiz sonucu (A, analysis_result v1.0) -> analysis_result satırı -> kalite kapısı ->
// ajan (C, POST /api/triage) -> triage_result. Ajan yoksa yerel kurallara düşer.
// Eski gövde ({quality, heartRate, spo2, redFlag}) hâlâ kabul edilir ve doğrudan runTriage'a gider.
app.post("/api/triage/:sessionId", requireRole("app","admin"), async (req,res) => {
  const sessionId = req.params.sessionId;
  if (!isValidUUID(sessionId)) return res.status(400).json({ error: "Geçersiz oturum numarası" });
  try {
    if (Array.isArray(req.body)) return res.status(400).json({ error: "JSON nesnesi gerekli" });
    if (Object.keys(req.body).every(key => key === "redFlag")) {
      return res.status(201).json(await triageFromSession(sessionId, req.body.redFlag === true));
    }
    if (!isAnalysisResult(req.body)) {
      const { quality, heartRate, spo2, redFlag } = req.body;
      const result = runTriage({ quality, heartRate, spo2, redFlag });
      await db.query("CALL sp_save_triage($1,$2,$3,$4)", [sessionId, result.decision, result.reason, "gateway_fallback"]);
      return res.status(201).json({ ...result, sonuc: DECISION_FROM_DB[result.decision] });
    }
    const analysis = req.body;
    const label = QUALITY_LABEL[analysis.quality.status];
    if (!label) return res.status(400).json({ error: "quality.status ok, degraded veya retry olmalıdır" });
    const a = await db.query(
      "INSERT INTO analysis_result(session_id, quality_score, quality_label, summary) VALUES($1,NULL,$2,$3) RETURNING id",
      [sessionId, label, analysis]
    );
    const analysisId = Number(a.rows[0].id);

    let triage;
    if (analysis.quality.status === "retry") {
      triage = qualityGateTriage(analysis);              // kötü ölçümde ajana hiç sorulmaz
    } else {
      try {
        const r = await axios.post(AGENT_URL, analysisToAgentRequest(analysis, { sessionId, analysisId }), { timeout: 15000 });
        triage = r.data;
        if (!DECISION_TO_DB[triage.sonuc]) throw new Error(`ajan geçersiz sonuç döndürdü: ${triage.sonuc}`);
      } catch (e) {
        console.warn(`[gateway] ajan çağrısı başarısız, yerel kurallar: ${e.message}`);
        triage = fallbackTriage(analysis);
      }
    }
    await db.query("CALL sp_save_triage($1,$2,$3,$4)", [sessionId, DECISION_TO_DB[triage.sonuc], triage.gerekce, triage.kaynak]);
    res.status(201).json({ ...triage, analiz_id: analysisId, karar_kodu: DECISION_TO_DB[triage.sonuc] });
  } catch(e) { res.status(400).json({ error: e.message }); }
});

// Vue.js arayüzünün canlı ekranı (C'nin dataReader.js'i bu biçimi okur). :id = oturum UUID'si
// ya da "latest" (en son başlatılan oturum).
app.get("/api/sessions/:id/latest", requireRole("app","admin"), async (req,res) => {
  try {
    const s = await db.query(
      `SELECT s.id, p.subject_code, d.device_code, c.consent_given, s.started_at, s.ended_at, s.status
       FROM session s JOIN participant p ON p.id=s.participant_id JOIN consent c ON c.id=s.consent_id
       LEFT JOIN device d ON d.id=s.device_id
       WHERE c.consent_given AND ($1='latest' OR s.id::text=$1) ORDER BY s.started_at DESC, s.id DESC LIMIT 1`, [req.params.id]
    );
    if (!s.rowCount) return res.status(404).json({ error: "Oturum bulunamadı" });
    const sess = s.rows[0];
    const [live, motion, analysis, triage, history, reference] = await Promise.all([
      // vw_live_session yalnızca aktif kayıtları döndürür. Bu görünüm tüm oturumlarda son dolu değerleri verir.
      db.query("SELECT measured_at, heart_rate_bpm, spo2, temperature_c FROM vw_analyst_masked WHERE session_id=$1", [sess.id]),
      db.query(`SELECT id, motion_x, motion_y, motion_z FROM measurement WHERE session_id=$1 AND motion_x IS NOT NULL
                ORDER BY measured_at DESC LIMIT 1`, [sess.id]),
      db.query("SELECT id, summary, quality_score, quality_label, created_at FROM analysis_result WHERE session_id=$1 ORDER BY created_at DESC, id DESC LIMIT 1", [sess.id]),
      db.query("SELECT * FROM triage_result WHERE session_id=$1 ORDER BY created_at DESC, id DESC LIMIT 1", [sess.id]),
      sessionPage(),
      db.query(`SELECT reference_heart_rate, reference_spo2, reference_temperature FROM reference_measurement
                WHERE session_id=$1 ORDER BY measured_at DESC, id DESC LIMIT 1`, [sess.id])
    ]);
    const l = live.rows[0] || {}, m = motion.rows[0] || {}, an = analysis.rows[0], tr = triage.rows[0];
    const num = (x) => (x == null ? null : Number(x));
    const ref = reference.rows[0] || {};
    const comparison = [
      ["Nabız (atım/dk)", l.heart_rate_bpm, ref.reference_heart_rate],
      ["Oksijen (%)", l.spo2, ref.reference_spo2],
      ["Sıcaklık (°C)", l.temperature_c, ref.reference_temperature]
    ].filter(([,v,r]) => v != null && r != null)
      .map(([olcum_tur,v,r]) => ({ olcum_tur, sensor_deger: num(v), referans_deger: num(r) }));

    res.json({
      oturum: { oturum_id: sess.id, anonim_kod: sess.subject_code, cihaz_ad: sess.device_code,
        onay_durum: sess.consent_given, baslangic: toUtc(sess.started_at), durum: sess.status, referans_kiyas: comparison,
        baslangic_zamani: toUtc(sess.started_at), bitis_zamani: toUtc(sess.ended_at) },
      olcum: { olcum_id: m.id ? Number(m.id) : null, oturum_id: sess.id, nabiz: num(l.heart_rate_bpm), spo2: num(l.spo2),
        sicaklik: num(l.temperature_c), accel_x: num(m.motion_x), accel_y: num(m.motion_y), accel_z: num(m.motion_z),
        motion_detected: Boolean(an && an.summary.motion?.fraction_moving > 0), olcum_zaman: toUtc(l.measured_at) },
      analiz_sonucu: an ? { analiz_id: Number(an.id), oturum_id: sess.id, kalite_skoru: score(an),
        aciklama: an.summary.quality?.message || (an.summary.quality?.reasons || []).map((r) => r.code).join(", ") || an.quality_label,
        analiz_zaman: toUtc(an.created_at) } : null,
      triyaj_sonucu: tr ? { triyaj_id: Number(tr.id), oturum_id: sess.id, analiz_id: an ? Number(an.id) : null, sonuc: DECISION_FROM_DB[tr.decision],
        gerekce: tr.reason, sonuc_zaman: toUtc(tr.created_at), kaynak: tr.source || "rule_engine", tetiklenen_kurallar: [] } : null,
      ...history
    });
  } catch(e) { res.status(500).json({ error: "Oturum verileri alınamadı" }); }
});

// Hazır API örneği: Open-Meteo hava kalitesi. İstek koordinat ister.
// Bu servis proje planında geçici API olarak düşünülmüştür; hocanın kabulü teyit edilmelidir.
app.get("/api/external/air-quality", async (req,res) => {
  const latitude = Number(req.query.latitude), longitude = Number(req.query.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude))
    return res.status(400).json({ error: "latitude ve longitude sayısal olmalıdır" });
  try {
    const url = process.env.AIR_QUALITY_BASE_URL || "https://air-quality-api.open-meteo.com/v1/air-quality";
    const response = await axios.get(url, {
      params: { latitude, longitude, hourly: "pm10,pm2_5,nitrogen_dioxide", forecast_days: 1 },
      timeout: 8000
    });
    res.json({ provider: "Open-Meteo Air Quality", data: response.data });
  } catch(e) { res.status(502).json({ error: "Hazır API'ye erişilemedi", detail: e.message }); }
});

app.use((err,req,res,next) => res.status(500).json({ error: "Beklenmeyen sunucu hatası" }));

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  app.listen(port, () => console.log(`API gateway http://localhost:${port}`));
}
module.exports = { app };
