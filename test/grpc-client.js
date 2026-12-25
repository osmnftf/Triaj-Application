require("dotenv").config();

const grpc = require("@grpc/grpc-js");
const protoLoader = require("@grpc/proto-loader");
const path = require("path");

const protoPath = path.join(__dirname, "../proto/sensor.proto");

const definition = protoLoader.loadSync(protoPath, {
  keepCase: true,
  longs: String,
  enums: String,
  defaults: true,
  oneofs: true
});

const proto = grpc.loadPackageDefinition(definition).iot.sensors;

const client = new proto.SensorIngest(
  process.env.GRPC_ADDRESS || "localhost:50051",
  grpc.credentials.createInsecure()
);

async function main() {
  const sessionId = process.argv[2] || await require("./soap-client").startDemoSession();
  if (!sessionId) return client.close();
  client.StoreMeasurement({
    subject_code: "S001",
    session_id: sessionId,
    timestamp_ms: Date.now(),
    heart_rate: {
      bpm: 78,
      spo2: 98
    }
  }, (err, response) => {
    if (err || !response.success) {
      console.error("gRPC test hatası:", err?.message || response.message);
      process.exitCode = 1;
    } else {
      console.log("gRPC yanıtı:", response);
    }

    client.close();
  });
}

main();
