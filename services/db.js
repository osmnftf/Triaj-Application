// Servislerin ortak PostgreSQL bağlantı havuzu. Bağlantı adresi .env içindeki DATABASE_URL'den okunur.
const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const { Pool } = require("pg");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSL === "true" ? true : undefined
});

module.exports = {
  pool,
  query: (text, params) => pool.query(text, params),
  getClient: () => pool.connect()
};
