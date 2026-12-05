
const grpc = require("@grpc/grpc-js");
const protoLoader = require("@grpc/proto-loader");
const path = require("path");
const PROTO_PATH = path.join(
    __dirname,
    "../../proto/sensor.proto"
);
const packageDefinition = protoLoader.loadSync(
    PROTO_PATH,
    {
        keepCase: true,
        longs: String,
        enums: String,
        defaults: true,
        oneofs: true
    }
);
const proto = grpc.loadPackageDefinition(packageDefinition);
function streamSensorData(call, callback) {

    console.log("Sensör veri akışı başladı.");

    let messageCount = 0;

    call.on("data", (sensorData) => {

        messageCount++;

        console.log("Yeni sensör verisi:");
        console.log(sensorData);
        if (!sensorData.device_id) {
            console.log("Uyarı: Cihaz kimliği eksik.");
            return;
        }
        console.log("Cihaz:", sensorData.device_id);

        if (sensorData.heart_rate) {
            console.log("Nabız:", sensorData.heart_rate.bpm);
        }

        if (sensorData.audio) {
            console.log("Ses verisi alındı.");
        }

        if (sensorData.temperature) {
            console.log(
                "Sıcaklık:",
                sensorData.temperature.celsius
            );
        }

        if (sensorData.motion) {
            console.log(
                "Hareket:",
                sensorData.motion.motion_detected
            );
        }
    });

    call.on("end", () => {

        console.log("Veri akışı tamamlandı.");

        callback(null, {
            success: true,
            message: messageCount + " sensör mesajı alındı."
        });
    });

    call.on("error", (error) => {
        console.error("gRPC hatası:", error.message);
    });
}

const server = new grpc.Server();

server.addService(
    proto.iot.sensors.SensorService.service,
    {
        streamSensorData: streamSensorData
    }
);
server.bindAsync(
    "0.0.0.0:50051",
    grpc.ServerCredentials.createInsecure(),
    (error, port) => {

        if (error) {
            console.error("Sunucu başlatılamadı:", error);
            return;
        }

        console.log("gRPC sunucusu çalışıyor. Port:", port);
    }
);
