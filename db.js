'use strict';
require('dotenv').config();
const sql = require('mssql');

// =========================
// BASE SQL SERVER CONFIG
// =========================
const BASE_CONFIG = {
  user:     process.env.DB_USER     || 'sa',
  password: process.env.DB_PASSWORD || 'ass.2013',
  server:   process.env.DB_SERVER   || '121.0.0.180',
  port:     parseInt(process.env.DB_PORT || '1433'),
  options: {
    encrypt: false,
    trustServerCertificate: true,
  },
  pool: {
    max: 10,
    min: 0,
    idleTimeoutMillis: 30000,
  },
  connectionTimeout: 15000,
  requestTimeout:    30000,
};

// =========================
// KNOWN DATABASES
// dblist  → master registry (dbo.koneksi)
// others  → each company's own DB (tca, tic, dtp, acc, pma, AKP, SSB, sow, sap, FAM, CSB)
// getPool() also accepts any catalog string dynamically from dbo.koneksi
// =========================
const STATIC_DATABASES = {
  dblist: 'dblist',
  tca:    'tca',
  tic:    'tic',
  dtp:    'dtp',
  acc:    'acc',
  pma:    'pma',
  AKP:    'AKP',
  SSB:    'SSB',
  sow:    'sow',
  sap:    'sap',
  FAM:    'FAM',
  CSB:    'CSB',
};

// =========================
// POOL CACHE
// Key = dbName so the same database is never opened twice
// =========================
const _pools = {};

/**
 * getPool(dbKey)
 * Accepts a key from STATIC_DATABASES OR any raw catalog name from dbo.koneksi.
 * Returns a live, cached ConnectionPool for that database.
 */
async function getPool(dbKey = 'dblist') {
  const dbName = STATIC_DATABASES[dbKey] || dbKey;

  if (_pools[dbName] && _pools[dbName].connected) {
    return _pools[dbName];
  }

  const config = { ...BASE_CONFIG, database: dbName };
  const pool   = new sql.ConnectionPool(config);

  pool.on('error', (err) => {
    console.error(`❌ DB ERROR (${dbName}):`, err.message);
    delete _pools[dbName];
  });

  await pool.connect();
  console.log(`✅ Connected → ${dbName}`);
  _pools[dbName] = pool;
  return pool;
}

// =========================
// TEST CONNECTION (node db.js)
// =========================
async function testConnection() {
  try {
    const pool   = await getPool('dblist');
    const result = await pool.request().query(
      `SELECT DB_NAME() as dbName, GETDATE() as serverTime`
    );
    console.log('✅ CONNECTION SUCCESS');
    console.log(result.recordset[0]);
  } catch (err) {
    console.error('❌ CONNECTION FAILED:', err.message);
  }
}

async function testQuery() {
  try {
    const pool   = await getPool('dblist');
    const result = await pool.request().query(
      `SELECT company, catalog FROM dbo.koneksi`
    );
    console.log('📊 COMPANY LIST (dbo.koneksi):');
    console.table(result.recordset);
  } catch (err) {
    console.error('❌ QUERY FAILED:', err.message);
  }
}

// Only runs when called directly: node db.js
if (require.main === module) {
  (async () => {
    console.log('🔍 TESTING DATABASE...');
    await testConnection();
    await testQuery();
    process.exit(0);
  })();
}

module.exports = { sql, getPool };