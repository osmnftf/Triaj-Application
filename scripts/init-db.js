require("dotenv").config();
const fs = require("fs");
const path = require("path");
const db = require("../services/db");

// Kullanım: npm run db:init            -> şema + view/fonksiyon/prosedür/roller
//           npm run db:init -- --demo  -> ayrıca demo katılımcı/cihaz/onam verisi
const files = ["schema.sql", "view_function_procedure.sql"];
if (process.argv.includes("--demo")) files.push("demo_data.sql");

(async () => {
  try {
    for (const file of files) {
      const sql = fs.readFileSync(path.join(__dirname, "../db", file), "utf8");
      await db.query(sql);
      console.log(`${file} uygulandı`);
    }
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await db.pool.end();
  }
})();
