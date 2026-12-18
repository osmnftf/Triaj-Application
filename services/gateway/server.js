
require("dotenv").config();

const express = require("express");
const axios = require("axios");
const db = require("../db");
const { runTriage } = require("./orchestrator");

const app = express();
app.use(express.json());

function isValidUUID(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function normalizeDecision(decision) {
  const decisions = {
    normal: "normal",
    monitor: "izle",
    seek_care: "doktora başvurun",
    remeasure: "tekrar ölçün"
  };

  return decisions[decision] || "izle";
}

function requireRole(...allowed) {
  return (req, res, next) => {
    const role = (req.header("x-user-role") || "app").toLowerCase();

    if (!allowed.includes(role)) {
      return res.status(403).json({
        error: "Bu işlem için yetkiniz yok"
      });
    }

    req.userRole = role;
    next();
  };
}

app.get("/health", (req, res) => {
  res.json({ status: "ok", service: "api-gateway" });
});

app.get("/api/sessions/:id", async (req, res) => {
  try {
    const r = await db.query(
      "SELECT * FROM vw_session_summary WHERE session_id=$1",
      [req.params.id]
    );

    if (!r.rowCount) {
      return res.status(404).json({ error: "Oturum bulunamadı" });
    }

    res.json(r.rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get("/api/sessions/:id/latest", async (req, res) => {
  const sessionId = req.params.id;

  if (!isValidUUID(sessionId)) {
    return res.status(400).json({
      error: "Geçerli bir PostgreSQL UUID gönderilmelidir."
    });
  }

  try {
    const sessionResult = await db.query(
      `SELECT
         s.id AS session_id,
         s.status,
         s.started_at,
         s.ended_at,
         c.consent_given AS onay_durum,
         m.id AS olcum_id,
         m.measured_at AS olcum_zaman,
         m.heart_rate_bpm,
         m.spo2,
         m.temperature_c,
         m.motion_x,
         m.motion_y,
         m.motion_z
       FROM session s
       LEFT JOIN consent c ON c.id = s.consent_id
       LEFT JOIN LATERAL (
         SELECT *
         FROM measurement
         WHERE session_id = s.id
         ORDER BY measured_at DESC
         LIMIT 1
       ) m ON TRUE
       WHERE s.id = $1`,
      [sessionId]
    );

    if (!sessionResult.rowCount) {
      return res.status(404).json({
        error: "Oturum bulunamadı"
      });
    }

    const row = sessionResult.rows[0];

    const analysisResult = await db.query(
      `SELECT id, quality_score, quality_label, summary
       FROM analysis_result
       WHERE session_id = $1
       ORDER BY id DESC
       LIMIT 1`,
      [sessionId]
    );

    const triageResult = await db.query(
      `SELECT id, decision, reason, created_at
       FROM triage_result
       WHERE session_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [sessionId]
    );

    const historyResult = await db.query(
      `SELECT
         s.id AS oturum_id,
         s.status AS durum,
         s.started_at AS baslangic_zamani,
         s.ended_at AS bitis_zamani,
         COUNT(m.id) AS olcum_sayisi
       FROM session s
       LEFT JOIN measurement m ON m.session_id = s.id
       WHERE s.participant_id = (
         SELECT participant_id FROM session WHERE id = $1
       )
       AND s.id <> $1
       GROUP BY s.id
       ORDER BY s.started_at DESC
       LIMIT 20`,
      [sessionId]
    );

    const analysis = analysisResult.rows[0] || null;
    const triage = triageResult.rows[0] || null;

    res.json({
      oturum: {
        oturum_id: row.session_id,
        durum: row.status,
        baslangic_zamani: row.started_at,
        bitis_zamani: row.ended_at,
        onay_durum: row.onay_durum === true
      },

      olcum: {
        olcum_id: row.olcum_id,
        oturum_id: row.session_id,
        nabiz: row.heart_rate_bpm,
        spo2: row.spo2,
        sicaklik: row.temperature_c,
        accel_x: row.motion_x,
        accel_y: row.motion_y,
        accel_z: row.motion_z,
        olcum_zaman: row.olcum_zaman
      },

      analiz_sonucu: analysis ? {
        analiz_id: analysis.id,
        oturum_id: row.session_id,
        aciklama: analysis.quality_label || "",
        kalite_skoru: analysis.quality_score == null
          ? null
          : Number(analysis.quality_score) / 100,
        analiz_zaman: null,
        detay: analysis.summary
      } : null,

      triyaj_sonucu: triage ? {
        triyaj_id: triage.id,
        oturum_id: row.session_id,
        sonuc: normalizeDecision(triage.decision),
        gerekce: triage.reason,
        sonuc_zaman: triage.created_at
      } : null,

      gecmis_oturumlar: historyResult.rows
    });

  } catch (e) {
    console.error("Son ölçüm API hatası:", e.message);

    res.status(500).json({
      error: "Oturum verileri alınamadı"
    });
  }
});

app.get(
  "/api/analyst/sessions",
  requireRole("analyst", "admin"),
  async (req, res) => {
    try {
      const r = await db.query(
        "SELECT * FROM vw_analyst_masked ORDER BY measured_at DESC LIMIT 200"
      );

      res.json(r.rows);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  }
);


app.post(
  "/api/triage/:sessionId",
  requireRole("app", "admin"),
  async (req, res) => {
    const sessionId = req.params.sessionId;

    if (!isValidUUID(sessionId)) {
      return res.status(400).json({
        error: "Geçerli bir PostgreSQL UUID gönderilmelidir."
      });
    }

    const client = await db.getClient();

    try {
      await client.query("BEGIN");

      const measurementResult = await client.query(
        `SELECT
           s.id,
           c.consent_given,
           m.heart_rate_bpm,
           m.spo2
         FROM session s
         LEFT JOIN consent c ON c.id = s.consent_id
         LEFT JOIN LATERAL (
           SELECT heart_rate_bpm, spo2
           FROM measurement
           WHERE session_id = s.id
           ORDER BY measured_at DESC
           LIMIT 1
         ) m ON TRUE
         WHERE s.id = $1
         FOR UPDATE OF s`,
        [sessionId]
      );

      if (!measurementResult.rowCount) {
        throw new Error("Oturum bulunamadı.");
      }

      const measurement = measurementResult.rows[0];

      if (measurement.consent_given !== true) {
        throw new Error("Geçerli kullanıcı onamı bulunamadı.");
      }

      if (
        measurement.heart_rate_bpm == null ||
        measurement.spo2 == null
      ) {
        throw new Error("Kalite değerlendirmesi için nabız ve SpO2 ölçümü gereklidir.");
      }

      const qualityResult = await client.query(
        "SELECT fn_quality_score($1, $2) AS quality_score",
        [measurement.spo2, measurement.heart_rate_bpm]
      );

      const qualityScore = Number(qualityResult.rows[0].quality_score);

      const qualityLabel =
        qualityScore >= 100 ? "good" : "poor";

      const analysisInsert = await client.query(
        `INSERT INTO analysis_result
           (session_id, quality_score, quality_label, summary)
         VALUES ($1, $2, $3, $4::jsonb)
         RETURNING id, created_at`,
        [
          sessionId,
          qualityScore,
          qualityLabel,
          JSON.stringify({
            heart_rate: Number(measurement.heart_rate_bpm),
            spo2: Number(measurement.spo2),
            quality_source: "fn_quality_score"
          })
        ]
      );
      
      const result = runTriage({
        quality: qualityScore,
        heartRate: measurement.heart_rate_bpm,
        spo2: measurement.spo2,
        redFlag: req.body.redFlag === true
      });

      await client.query(
        "CALL sp_save_triage($1, $2, $3)",
        [sessionId, result.decision, result.reason]
      );

      await client.query("COMMIT");

      res.status(201).json({
        analysis_id: analysisInsert.rows[0].id,
        quality_score: qualityScore,
        quality_score_c: qualityScore / 100,
        quality_label: qualityLabel,
        decision: normalizeDecision(result.decision),
        reason: result.reason
      });

    } catch (e) {
      await client.query("ROLLBACK");

      res.status(400).json({
        error: e.message
      });

    } finally {
      client.release();
    }
  }
);

app.get("/api/external/air-quality", async (req, res) => {
  const latitude = Number(req.query.latitude);
  const longitude = Number(req.query.longitude);

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return res.status(400).json({
      error: "latitude ve longitude sayısal olmalıdır"
    });
  }

  try {
    const url = process.env.AIR_QUALITY_BASE_URL ||
      "https://air-quality-api.open-meteo.com/v1/air-quality";

    const response = await axios.get(url, {
      params: {
        latitude,
        longitude,
        hourly: "pm10,pm2_5,nitrogen_dioxide",
        forecast_days: 1
      },
      timeout: 8000
    });

    res.json({
      provider: "Open-Meteo Air Quality",
      data: response.data
    });

  } catch (e) {
    console.log(
      "Open-Meteo hata detayı:",
      e.response?.data || e.message
    );

    res.status(502).json({
      error: "Hazır API'ye erişilemedi",
      detail: e.response?.data || e.message
    });
  }
});

app.use((err, req, res, next) => {
  res.status(500).json({
    error: "Beklenmeyen sunucu hatası"
  });
});

const port = Number(process.env.PORT || 3000);

app.listen(port, () => {
  console.log(`API gateway http://localhost:${port}`);
});

