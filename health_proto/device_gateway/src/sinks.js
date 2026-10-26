// Geçit çıkışları. Her sink `write(msg)` (Promise dönebilir) ve `close()` sağlar.
//
//   JsonlSink  — her mesaj bir JSON satırı (ikili alanlar base64). Hafta 2: B ve C gRPC beklemeden
//                bu çıktıyla çalışabilir; hata ayıklamada da kullanılır.
//   GrpcSink   — Hafta 3: B'nin sensor.proto'su sabitlenince doldurulacak (grpc_sink.js).

export class JsonlSink {
  constructor(stream, { includeAudio = true } = {}) {
    this.stream = stream;
    this.includeAudio = includeAudio;
  }

  write(msg) {
    if (msg.kind === 'audio_chunk' && !this.includeAudio) return;
    const out = {};
    for (const [k, v] of Object.entries(msg)) out[k] = Buffer.isBuffer(v) ? v.toString('base64') : v;
    const line = JSON.stringify(out);
    if (!this.stream.write(line + '\n')) {
      return new Promise((resolve) => this.stream.once('drain', resolve));
    }
  }

  close() {
    if (this.stream !== process.stdout) {
      return new Promise((resolve) => this.stream.end(resolve));
    }
  }
}

export class MemorySink {
  constructor() {
    this.messages = [];
  }

  write(msg) {
    this.messages.push(msg);
  }

  close() {}
}
