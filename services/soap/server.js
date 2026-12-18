require("dotenv").config();
const http = require("http");
const fs = require("fs");
const path = require("path");
const soap = require("soap");
const db = require("../db");

const service = {
  SessionService: {
    SessionPort: {
      async StartSession(args) {
        if (String(args.consentGiven) !== "true") throw new Error("Onam olmadan oturum açılamaz");
        const client = await db.getClient();
        try {
          await client.query("BEGIN");
          let p = await client.query(
            "INSERT INTO participant(subject_code) VALUES($1) ON CONFLICT(subject_code) DO UPDATE SET subject_code=EXCLUDED.subject_code RETURNING id",
            [args.subjectCode]
          );
          let d = await client.query(
            "INSERT INTO device(device_code) VALUES($1) ON CONFLICT(device_code) DO UPDATE SET device_code=EXCLUDED.device_code RETURNING id",
            [args.deviceCode]
          );
          const c = await client.query(
            "INSERT INTO consent(participant_id,consent_given) VALUES($1,true) RETURNING id", [p.rows[0].id]
          );
          const s = await client.query(
            "INSERT INTO session(participant_id,device_id,consent_id) VALUES($1,$2,$3) RETURNING id",
            [p.rows[0].id,d.rows[0].id,c.rows[0].id]
          );
          await client.query("COMMIT");
          return { sessionId: s.rows[0].id, status: "active" };
        } catch (e) { await client.query("ROLLBACK"); throw e; }
        finally { client.release(); }
      },
      async GetSession(args) {
        const r = await db.query(
          `SELECT s.id,p.subject_code,s.status,s.started_at FROM session s
           JOIN participant p ON p.id=s.participant_id WHERE s.id=$1`, [args.sessionId]
        );
        if (!r.rowCount) throw new Error("Oturum bulunamadı");
        const s = r.rows[0];
        return { sessionId: s.id, subjectCode: s.subject_code, status: s.status, startedAt: s.started_at.toISOString() };
      }
    }
  }
};

// WSDL'deki soap:address 8001'e sabit; istemciler doğru porta gitsin diye çalışılan port yazılır.
function start(port = Number(process.env.SOAP_PORT || 8001)) {
  const server = http.createServer((req,res) => res.end("SOAP SessionService"));
  return new Promise((resolve) => server.listen(port, () => {
    const actual = server.address().port;
    const wsdl = fs.readFileSync(path.join(__dirname, "../../wsdl/session.wsdl"), "utf8")
      .replace(/location="http:\/\/localhost:\d+\/session"/, `location="http://localhost:${actual}/session"`);
    soap.listen(server, "/session", service, wsdl);
    resolve(server);
  }));
}

if (require.main === module) start().then((s) => console.log(`SOAP servisi http://localhost:${s.address().port}/session?wsdl`));
module.exports = { service, start };
