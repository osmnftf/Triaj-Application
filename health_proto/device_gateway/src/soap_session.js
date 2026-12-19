// B'nin SOAP SessionService'ine (wsdl/session.wsdl) istemci: geçit oturumu kendisi açar, dönen UUID'yi
// --ingest'te kullanır. Ek paket yok; document/literal zarfı elle kurulur (WSDL'de iki işlem, düz alanlar).
//
// Onam: CLAUDE.md gereği onamsız oturum açılmaz. İstemci consentGiven=false'u servise hiç göndermez;
// servis de ayrıca reddeder (services/soap/server.js).

const NS = 'http://example.org/health/session';

const esc = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);

export function envelope(operation, fields) {
  const body = Object.entries(fields).map(([k, v]) => `<${k}>${esc(v)}</${k}>`).join('');
  return '<?xml version="1.0" encoding="UTF-8"?>'
    + '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:tns="' + NS + '">'
    + `<soap:Body><tns:${operation}Request>${body}</tns:${operation}Request></soap:Body></soap:Envelope>`;
}

// Yanıttan düz alanları okur (ön ekli ya da ön eksiz etiket). Fault varsa hata fırlatır: SOAP 1.1
// `faultstring` ya da node-soap'un SOAP 1.1 bağlamasında da döndürdüğü 1.2 biçimi `Reason/Text` (denendi).
export function parseResponse(xml, names) {
  const fault = xml.match(/<(?:\w+:)?faultstring[^>]*>([\s\S]*?)<\/(?:\w+:)?faultstring>/)
    ?? xml.match(/<(?:\w+:)?Reason[^>]*>\s*<(?:\w+:)?Text[^>]*>([\s\S]*?)<\/(?:\w+:)?Text>/);
  if (fault) throw new Error(`SOAP hatası: ${fault[1].trim().replace(/^Error: /, '')}`);
  const out = {};
  for (const n of names) {
    const m = xml.match(new RegExp(`<(?:\\w+:)?${n}[^>]*>([^<]*)</(?:\\w+:)?${n}>`));
    out[n] = m ? m[1] : null;
  }
  return out;
}

async function call(url, operation, fields, names, { timeoutMs = 10000 } = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: `"${operation}"` },
    body: envelope(operation, fields),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const xml = await res.text();
  const out = parseResponse(xml, names);   // 500 + Fault da burada hataya döner
  if (!res.ok) throw new Error(`SOAP HTTP ${res.status}`);
  return out;
}

export async function startSession(url, { subjectCode, deviceCode, consentGiven }) {
  if (consentGiven !== true) throw new Error('Onam olmadan oturum açılamaz (--consent)');
  if (!subjectCode) throw new Error('anonim kod (--subject) zorunlu');
  const r = await call(url, 'StartSession', { subjectCode, consentGiven: 'true', deviceCode },
    ['sessionId', 'status']);
  if (!r.sessionId) throw new Error('SOAP yanıtında sessionId yok');
  return r;
}

export async function getSession(url, sessionId) {
  return call(url, 'GetSession', { sessionId }, ['sessionId', 'subjectCode', 'status', 'startedAt']);
}
