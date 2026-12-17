// Servislerin ortak PostgreSQL bağlantı havuzu. Bağlantı adresi .env içindeki DATABASE_URL'den okunur.
require("dotenv").config();
const { Pool } = require("pg");

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

module.exports = {
  pool,
  query: (text, params) => pool.query(text, params),
  getClient: () => pool.connect()
};
