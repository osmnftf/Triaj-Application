// Bayt kaynakları: gerçek seri port (ESP32) veya TCP (simülatör, socket://host:port).
// İkisi de Node Readable stream döner; geçit `for await` ile okur.

import net from 'node:net';

export async function openSource(port, { baud = 921600 } = {}) {
  if (port.startsWith('socket://')) {
    const [host, p] = splitHostPort(port.slice('socket://'.length));
    const sock = net.connect({ host, port: p });
    await new Promise((resolve, reject) => {
      sock.once('connect', resolve);
      sock.once('error', reject);
    });
    return sock;
  }
  // serialport yalnızca gerçek port için yüklenir; testler ve simülatör onsuz çalışır.
  const { SerialPort } = await import('serialport');
  const sp = new SerialPort({ path: port, baudRate: baud, autoOpen: false });
  await new Promise((resolve, reject) => sp.open((err) => (err ? reject(err) : resolve())));
  return sp;
}

function splitHostPort(s) {
  const i = s.lastIndexOf(':');
  if (i < 0) throw new Error(`socket URL needs host:port, got ${s}`);
  return [s.slice(0, i) || '127.0.0.1', Number(s.slice(i + 1))];
}
