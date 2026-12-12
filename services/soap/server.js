
require("dotenv").config();

const http = require("http");
const fs = require("fs");
const path = require("path");
const soap = require("soap");
const db = require("../db");

const service = {
  SensorService: {
    SensorPort: {

      async StreamSensorData(args) {

        const sensorData = args.sensorData;

        console.log("Yeni sensör verisi:");
        console.log(sensorData);

        if (!sensorData.device_id) {
          throw new Error("Cihaz kimliği eksik.");
        }

        const client = await db.getClient();

        try {
          await client.query("BEGIN");

          // Cihaz kaydını bul veya oluştur
          const device = await client.query(
            `INSERT INTO device(device_code)
             VALUES($1)
             ON CONFLICT(device_code)
             DO UPDATE SET device_code = EXCLUDED.device_code
             RETURNING id`,
            [sensorData.device_id]
          );

          const deviceId = device.rows[0].id;

          // Nabız verisi
          const heartRate = sensorData.heart_rate?.bpm ?? null;

          // Ses verisi
          const audio = sensorData.audio
            ? JSON.stringify(sensorData.audio)
            : null;

          // Sıcaklık verisi
          const temperature =
            sensorData.temperature?.celsius ?? null;

          // Hareket verisi
          const motion =
            sensorData.motion?.motion_detected ?? null;

          // Sensör verilerini kaydet
          await client.query(
            `INSERT INTO sensor_data
             (device_id, heart_rate, audio, temperature, motion)
             VALUES ($1, $2, $3, $4, $5)`,
            [
              deviceId,
              heartRate,
              audio,
              temperature,
              motion
            ]
          );

          await client.query("COMMIT");

          console.log("Sensör verileri veritabanına kaydedildi.");

          return {
            success: true,
            message: "Sensör verileri başarıyla kaydedildi."
          };

        } catch (error) {

          await client.query("ROLLBACK");
          console.error("SOAP hatası:", error.message);
          throw error;

        } finally {
          client.release();
        }
      }
    }
  }
};

// WSDL dosyası
const wsdl = fs.readFileSync(
  path.join(__dirname, "../../wsdl/sensor.wsdl"),
  "utf8"
);

// HTTP sunucusu
const server = http.createServer((req, res) => {
  res.end("SOAP SensorService");
});

const port = Number(process.env.SOAP_PORT || 8001);

server.listen(port, () => {

  soap.listen(server, "/sensor", service, wsdl);

  console.log(
    `SOAP servisi http://localhost:${port}/sensor?wsdl`
  );

});
