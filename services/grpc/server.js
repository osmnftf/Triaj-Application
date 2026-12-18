require("dotenv").config();
const grpc = require("@grpc/grpc-js");
const protoLoader = require("@grpc/proto-loader");
const path = require("path");
const db = require("../db");

const protoPath = path.join(__dirname, "../../proto/sensor.proto");
const definition = protoLoader.loadSync(protoPath, {
  keepCase: true, longs: String, enums: String, defaults: true, oneofs: true
});
const proto = grpc.loadPackageDefinition(definition).iot.sensors;

async function storeMeasurement(call, callback) {
  const d = call.request;
  try {
    if (!d.session_id || !(Number(d.timestamp_ms) > 0)) throw new Error("session_id ve timestamp_ms zorunludur");
    const p = d.payload;
    const values = {
      heart_rate_bpm: p === "heart_rate" ? d.heart_rate.bpm : null,
      // optional alan: gönderilmediyse proto varsayılanı 0 olur, onu değil NULL yazıyoruz
      spo2: p === "heart_rate" && d.heart_rate._spo2 === "spo2" ? d.heart_rate.spo2 : null,
      temperature_c: p === "temperature" ? d.temperature.celsius : null,
      audio_rms: p === "audio" ? d.audio.rms : null,
      motion_x: p === "motion" ? d.motion.ax : null,
      motion_y: p === "motion" ? d.motion.ay : null,
      motion_z: p === "motion" ? d.motion.az : null
    };
    const result = await db.query(
      `INSERT INTO measurement
       (session_id, measured_at, heart_rate_bpm, spo2, temperature_c, audio_rms, motion_x, motion_y, motion_z)
       VALUES ($1,to_timestamp($2 / 1000.0),$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [d.session_id, Number(d.timestamp_ms), values.heart_rate_bpm, values.spo2,
       values.temperature_c, values.audio_rms, values.motion_x, values.motion_y, values.motion_z]
    );
    callback(null, { success: true, measurement_id: String(result.rows[0].id), message: "Veri PostgreSQL'e yazıldı" });
  } catch (err) {
    callback(null, { success: false, measurement_id: "", message: err.message });
  }
}

function createServer() {
  const server = new grpc.Server();
  server.addService(proto.SensorIngest.service, { StoreMeasurement: storeMeasurement });
  return server;
}

function main() {
  const server = createServer();
  const address = process.env.GRPC_HOST || "0.0.0.0:50051";
  server.bindAsync(address, grpc.ServerCredentials.createInsecure(), (err, port) => {
    if (err) throw err;
    console.log(`gRPC SensorIngest ${address} üzerinde çalışıyor (port ${port})`);
  });
}

// Testler sunucuyu kendi portunda açar (test/proto_contract.test.js); doğrudan çalıştırılınca dinler.
if (require.main === module) main();
module.exports = { protoPath, storeMeasurement, createServer };
