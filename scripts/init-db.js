require("dotenv").config();
const fs = require("fs");
const path = require("path");
const db = require("../services/db");

// Kullanım: npm run db:init            -> şema + view/fonksiyon/prosedür/roller
//           npm run db:init -- --demo  -> ayrıca demo katılımcı/cihaz/onam verisi
const FILES = ["schema.sql", "view_function_procedure.sql"];

async function initDb({ demo = false, log = console.log } = {}) {
  const files = demo ? [...FILES, "demo_data.sql"] : FILES;
  for (const file of files) {
    const sql = fs.readFileSync(path.join(__dirname, "../db", file), "utf8");
    await db.query(sql);
    log(`${file} uygulandı`);
  }
}

if (require.main === module) {
  (async () => {
    try {
      await initDb({ demo: process.argv.includes("--demo") });
    } catch (e) {
      console.error(e);
      process.exitCode = 1;
    } finally {
      await db.pool.end();
    }
  })();
}
module.exports = { initDb };
