// scripts/demo.ps1 için: çıkış kodu 0 = şema kurulu, 3 = veritabanı var ama şema yok, 4 = bağlanılamadı.
// PostgreSQL portu açtıktan sonra da birkaç saniye bağlantı reddedebilir (57P03: düzgün kapanmamışsa kurtarma
// yapar); bu geçici durumlarda 30 s'ye kadar yeniden denenir, diğer hatalarda hemen çıkılır.
require("dotenv").config();
const { Pool } = require("pg");
const TRANSIENT = new Set(["57P03", "ECONNREFUSED", "ECONNRESET"]);
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function main() {
  const deadline = Date.now() + 30000;
  for (;;) {
    try {
      const r = await pool.query("SELECT to_regclass('public.session') AS r");
      return r.rows[0].r ? 0 : 3;
    } catch (e) {
      if (!TRANSIENT.has(e.code) || Date.now() > deadline) {
        console.error(e.message);
        return 4;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}
main().then((code) => pool.end().then(() => process.exit(code)));
