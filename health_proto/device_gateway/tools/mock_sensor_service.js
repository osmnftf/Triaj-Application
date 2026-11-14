#!/usr/bin/env node
// SensorService'in SAHTE karşılığı: gelen akışı sayar, hiçbir şey kaydetmez. Geçidin gRPC çıkışını
// B'nin servisi olmadan denemek ve testler içindir; asıl servis (gRPC → PostgreSQL) B'nindir.
//
//   node tools/mock_sensor_service.js [--port 50051] [--proto DOSYA]

import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import grpc from '@grpc/grpc-js';
import { DEFAULT_PROTO, loadSensorService } from '../src/grpc_sink.js';

// onMessage(SensorData) her mesajda, onEnd(özet) her akış kapanışında çağrılır. Atanan portu döner.
export async function startMockService({ port = 0, protoPath = DEFAULT_PROTO, onMessage = () => {}, onEnd = () => {} } = {}) {
  const server = new grpc.Server();
  server.addService(loadSensorService(protoPath).service, {
    StreamSensorData(call, callback) {
      const counts = {};
      let received = 0;
      call.on('data', (m) => {
        received++;
        counts[m.payload] = (counts[m.payload] ?? 0) + 1;
        onMessage(m);
      });
      call.on('end', () => {
        onEnd({ received, counts });
        callback(null, { success: true, message: JSON.stringify(counts), received });
      });
      call.on('error', () => onEnd({ received, counts, aborted: true }));
    },
  });
  const bound = await new Promise((resolve, reject) => {
    server.bindAsync(`127.0.0.1:${port}`, grpc.ServerCredentials.createInsecure(), (err, p) => (err ? reject(err) : resolve(p)));
  });
  return { server, port: bound };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values: a } = parseArgs({
    options: { port: { type: 'string', default: '50051' }, proto: { type: 'string', default: DEFAULT_PROTO } },
  });
  const { port } = await startMockService({
    port: Number(a.port),
    protoPath: a.proto,
    onEnd: (s) => console.log('[mock] akış kapandı', JSON.stringify(s)),
  });
  console.log(`[mock] SensorService 127.0.0.1:${port} dinliyor (kaydetmez)`);
}
