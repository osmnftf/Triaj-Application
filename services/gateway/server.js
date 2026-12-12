require("dotenv").config();
const express = require("express");
const axios = require("axios");
const db = require("../db");
const { runTriage } = require("./orchestrator");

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

app.get("/api/sessions/:id", async (req,res) => {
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

app.post("/api/triage/:sessionId", requireRole("app","admin"), async (req,res) => {
  try {
    const { quality, heartRate, spo2, redFlag } = req.body;
    const result = runTriage({ quality, heartRate, spo2, redFlag });
    await db.query("CALL sp_save_triage($1,$2,$3)", [req.params.sessionId, result.decision, result.reason]);
    res.status(201).json(result);
  } catch(e) { res.status(400).json({ error: e.message }); }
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
      params: { latitude, longitude, hourly: "pm10,pm2_5, nitrogen_dioxide", forecast_days: 1 },
      timeout: 8000
    });
    res.json({ provider: "Open-Meteo Air Quality", data: response.data });
  } catch(e) { res.status(502).json({ error: "Hazır API'ye erişilemedi", detail: e.message }); }
});

app.use((err,req,res,next) => res.status(500).json({ error: "Beklenmeyen sunucu hatası" }));

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`API gateway http://localhost:${port}`));
