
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
  "localhost:50051",
  grpc.credentials.createInsecure()
);

client.StoreMeasurement(
  {
    subject_code: "S001",
    session_id: "ef49c50a-b35a-466e-a4df-16491d36fd62",
    timestamp_ms: Date.now(),
    heart_rate: {
      bpm: 78,
      spo2: 98
    }
  },
  (err, response) => {
    if (err) {
      console.error("gRPC bağlantı hatası:", err.message);
    } else {
      console.log("gRPC yanıtı:", response);
    }

    client.close();
  }
);
