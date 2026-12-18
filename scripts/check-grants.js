require("dotenv").config();
const db = require("../services/db");
const expected = require("../db/grants_expected.json");

// Kullanım: npm run db:check-grants   -> DATABASE_URL'deki veritabanının yetkilerini db/grants_expected.json ile karşılaştırır
// Fark varsa listeler ve 1 ile çıkar. Düzeltmek için: npm run db:init (yetki bloğu önce sıfırlar, sonra verir).
const ROLES = ["app_role", "analyst_role", "admin_role"];
const TABLE_PRIVS = ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"];
const SEQ_PRIVS = ["SELECT", "UPDATE", "USAGE"];

// public şemasındaki tablo, view, sequence ve rutinler; her rol için etkin izinler (PUBLIC dahil).
// Eklenti nesneleri (pgcrypto: gen_random_uuid vb.) bizim değil, dışarıda bırakılır.
const ACTUAL_SQL = `
WITH objs AS (
  SELECT c.oid, c.relname AS name, CASE c.relkind WHEN 'S' THEN 'seq' ELSE 'rel' END AS kind
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind IN ('r','v','S')
  UNION ALL
  SELECT p.oid, p.proname, 'routine' FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public'
)
, own AS (
  SELECT * FROM objs o WHERE NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid=o.oid AND d.deptype='e')
)
SELECT r.rolname AS role, o.name, o.kind,
  ARRAY(SELECT x FROM unnest($1::text[]) x WHERE o.kind='rel' AND has_table_privilege(r.oid, o.oid, x)) ||
  ARRAY(SELECT x FROM unnest($2::text[]) x WHERE o.kind='seq' AND has_sequence_privilege(r.oid, o.oid, x)) ||
  ARRAY(SELECT 'EXECUTE' WHERE o.kind='routine' AND has_function_privilege(r.oid, o.oid, 'EXECUTE')) AS privs
FROM pg_roles r CROSS JOIN own o WHERE r.rolname = ANY($3::text[])`;

function compare(rows) {
  const diffs = [];
  const seen = new Set();
  for (const { role, name, privs } of rows) {
    seen.add(`${role}.${name}`);
    const want = (expected[role][name] || "").split(",").filter(Boolean).sort().join(",");
    const got = [...new Set(privs)].sort().join(",");
    if (want !== got) diffs.push({ role, object: name, expected: want || "-", actual: got || "-" });
  }
  for (const role of ROLES)
    for (const name of Object.keys(expected[role]))
      if (!seen.has(`${role}.${name}`)) diffs.push({ role, object: name, expected: expected[role][name], actual: "(nesne yok)" });
  return diffs;
}

// Davranış denemesi: analist maskeli view'u okur, diğerlerini okuyamaz. Değişiklik yapılmaz (ROLLBACK).
async function probe(client) {
  const tries = [
    ["analyst_role", "SELECT 1 FROM vw_analyst_masked LIMIT 1", true],
    ["analyst_role", "SELECT 1 FROM vw_session_summary LIMIT 1", false],
    ["analyst_role", "SELECT 1 FROM participant LIMIT 1", false],
    ["app_role", "SELECT nextval('measurement_id_seq')", true],
    ["app_role", "SELECT 1 FROM vw_live_session LIMIT 1", true]
  ];
  const out = [];
  for (const [role, sql, shouldPass] of tries) {
    await client.query("BEGIN");
    let ok = true;
    try {
      await client.query(`SET LOCAL ROLE ${role}`);
      await client.query(sql);
    } catch { ok = false; }
    await client.query("ROLLBACK");
    if (ok !== shouldPass) out.push({ role, sql, expected: shouldPass ? "izinli" : "reddedilmeli", actual: ok ? "izinli" : "reddedildi" });
  }
  return out;
}

async function checkGrants() {
  const missing = (await db.query("SELECT unnest($1::text[]) AS r EXCEPT SELECT rolname FROM pg_roles", [ROLES])).rows;
  if (missing.length) return { diffs: missing.map(({ r }) => ({ role: r, object: "-", expected: "rol", actual: "(rol yok)" })), probes: [] };
  const { rows } = await db.query(ACTUAL_SQL, [TABLE_PRIVS, SEQ_PRIVS, ROLES]);
  const client = await db.getClient();
  try {
    return { diffs: compare(rows), probes: await probe(client) };
  } finally { client.release(); }
}

if (require.main === module) {
  (async () => {
    try {
      const { diffs, probes } = await checkGrants();
      if (!diffs.length && !probes.length) {
        console.log("Yetkiler db/grants_expected.json ile aynı; davranış denemeleri geçti.");
      } else {
        if (diffs.length) { console.log("Yetki farkları:"); console.table(diffs); }
        if (probes.length) { console.log("Davranış denemeleri:"); console.table(probes); }
        console.log("Düzeltmek için: npm run db:init");
        process.exitCode = 1;
      }
    } catch (e) {
      console.error(e.message);
      process.exitCode = 1;
    } finally {
      await db.pool.end();
    }
  })();
}
module.exports = { checkGrants };
