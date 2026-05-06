'use strict';
const express = require('express');
const jwt     = require('jsonwebtoken');
const cors    = require('cors');
const { getPool, sql } = require('./db');

const app    = express();
const SECRET = process.env.JWT_SECRET || 'rtms_secret_key';
const PORT   = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// ─────────────────────────────────────────────
// ROOT
// ─────────────────────────────────────────────
app.get('/', (req, res) => res.send('Backend RTMS Running ✅'));

// ─────────────────────────────────────────────
// HEALTH CHECK
// ─────────────────────────────────────────────
app.get('/health', (req, res) =>
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
);

// ─────────────────────────────────────────────
// GET /companies
// Flow step 2: Flutter calls this on startup.
// Backend reads dblist.dbo.koneksi and returns the company list.
// ─────────────────────────────────────────────
app.get('/companies', async (req, res) => {
  try {
    const pool = await sql.connect(dbConfig);

    const result = await pool.request().query(`
      SELECT id, name
      FROM companies
    `);

    res.status(200).json(result.recordset);

  } catch (error) {
    console.error('Error fetching companies:', error);

    res.status(500).json({
      success: false,
      message: 'Failed to load companies'
    });
  }
});

// ─────────────────────────────────────────────
// POST /login
//
// Full flow (from FLOW_LOGIN_PAGE.pdf):
//
//  Flutter sends { username, password, company }
//       │
//       ▼
//  Step A: SELECT catalog FROM dblist.dbo.koneksi WHERE company = @company
//       │
//       ▼
//  Step B: Connect to that company's database (e.g. "sow", "tca", …)
//       │
//       ▼
//  Step C: SELECT * FROM dbo.ms_login_kontrol WHERE username = @username
//    → user not found  → 404  "Username is not on the list"
//    → user found, wrong password → 401  "Password salah"
//    → user found, password correct → 200  issue JWT
// ─────────────────────────────────────────────
app.post('/login', async (req, res) => {
  const { username, password, company } = req.body;

  // ── Basic field validation ──────────────────────────────────────────────
  if (!username || !password) {
    return res.status(400).json({ message: 'You must enter your Username and Password' });
  }
  if (!company) {
    return res.status(400).json({ message: 'Please select a company' });
  }

  try {
    // ── Step A: Resolve catalog from dblist ────────────────────────────────
    const dblistPool = await getPool('dblist');
    const koneksiRes = await dblistPool.request()
      .input('company', sql.NVarChar, company)
      .query(`SELECT catalog FROM dbo.koneksi WHERE company = @company`);

    if (koneksiRes.recordset.length === 0) {
      return res.status(400).json({ message: 'Invalid company selected' });
    }

    const catalog = koneksiRes.recordset[0].catalog;
    console.log(`🔗 Company "${company}" → catalog "${catalog}"`);

    // ── Step B: Connect to the company's own database ──────────────────────
    const companyPool = await getPool(catalog);

    // ── Step C: Check username in dbo.ms_login_kontrol ────────────────────
    const userRes = await companyPool.request()
      .input('username', sql.NVarChar, username)
      .query(`
        SELECT username, password, fullname, jabatan, is_active
        FROM   dbo.ms_login_kontrol
        WHERE  username = @username
      `);

    // Username not found
    if (userRes.recordset.length === 0) {
      return res.status(404).json({ message: 'Username is not on the list' });
    }

    const user = userRes.recordset[0];

    // Account inactive
    if (user.is_active !== undefined && user.is_active === 0) {
      return res.status(403).json({ message: 'Account is inactive' });
    }

    // Wrong password
    // NOTE: If your passwords are hashed (MD5/bcrypt), replace this comparison.
    //       For plain text (current assumption based on flow doc): direct compare.
    if (user.password !== password) {
      return res.status(401).json({ message: 'Password salah' });
    }

    // ── Login successful → issue JWT ───────────────────────────────────────
    const token = jwt.sign(
      {
        username: user.username,
        fullname: user.fullname || user.username,
        jabatan:  user.jabatan  || '',
        company,
        catalog,
      },
      SECRET,
      { expiresIn: '8h' }
    );

    console.log(`✅ Login success: ${user.username} @ ${company} (${catalog})`);

    return res.json({
      message:  'Login berhasil',
      token,
      username: user.username,
      fullname: user.fullname || user.username,
      jabatan:  user.jabatan  || '',
      company,
      catalog,
    });

  } catch (err) {
    console.error('POST /login ERROR:', err.message);
    return res.status(500).json({ message: 'Server error. Please try again later.' });
  }
});

// ─────────────────────────────────────────────
// GET /profile  (JWT-protected)
// ─────────────────────────────────────────────
app.get('/profile', (req, res) => {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    return res.status(403).json({ message: 'Token not found' });
  }
  try {
    const decoded = jwt.verify(auth.split(' ')[1], SECRET);
    return res.json({
      username: decoded.username,
      fullname: decoded.fullname,
      jabatan:  decoded.jabatan,
      company:  decoded.company,
      catalog:  decoded.catalog,
    });
  } catch {
    return res.status(401).json({ message: 'Token is invalid or expired' });
  }
});

// ─────────────────────────────────────────────
// START
// Render.com injects PORT automatically.
// ─────────────────────────────────────────────
app.listen(PORT, '0.0.0.0', () => {
  console.log(`✅ Server running on port ${PORT}`);
});