require('dotenv').config();
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'vibevastr123';

app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

if (!fs.existsSync('uploads')) {
  fs.mkdirSync('uploads');
}

const db = new Database('reviews.db');
db.exec(`
  CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT DEFAULT 'product',
    productId TEXT,
    productTitle TEXT,
    productHandle TEXT,
    rating INTEGER NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    customerName TEXT NOT NULL,
    email TEXT NOT NULL,
    photos TEXT DEFAULT '[]',
    status TEXT DEFAULT 'pending',
    verified INTEGER DEFAULT 0,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => {
    const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, unique + path.extname(file.originalname));
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 3 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Only image files are allowed'));
  }
});

app.get('/api/reviews', (req, res) => {
  const { productId } = req.query;
  if (!productId) return res.status(400).json({ error: 'productId is required' });

  const rows = db.prepare(`
    SELECT id, productId, rating, title, body, customerName, photos, verified, createdAt 
    FROM reviews 
    WHERE productId = ? AND type = 'product' AND status = 'approved'
    ORDER BY createdAt DESC
  `).all(String(productId));

  const reviews = rows.map(r => ({
    ...r,
    photos: JSON.parse(r.photos || '[]'),
    verified: Boolean(r.verified)
  }));
  res.json({ reviews });
});

app.get('/api/store-reviews', (req, res) => {
  const rows = db.prepare(`
    SELECT id, rating, title, body, customerName, photos, verified, createdAt 
    FROM reviews 
    WHERE type = 'store' AND status = 'approved'
    ORDER BY createdAt DESC
  `).all();

  const reviews = rows.map(r => ({
    ...r,
    photos: JSON.parse(r.photos || '[]'),
    verified: Boolean(r.verified)
  }));
  res.json({ reviews });
});

app.post('/api/reviews', upload.array('photos', 3), (req, res) => {
  try {
    const { productId, productTitle, productHandle, rating, title, body, customerName, email, type } = req.body;
    const numRating = Number(rating);

    if (!numRating || numRating < 1 || numRating > 5 || !title || !body || !customerName || !email) {
      return res.status(400).json({ error: 'Please fill all required fields properly.' });
    }

    const photoUrls = (req.files || []).map(f => '/uploads/' + f.filename);
    const reviewType = type === 'store' ? 'store' : 'product';

    db.prepare(`
      INSERT INTO reviews (type, productId, productTitle, productHandle, rating, title, body, customerName, email, photos)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      reviewType,
      productId || '',
      productTitle || '',
      productHandle || '',
      numRating,
      title.trim(),
      body.trim(),
      customerName.trim(),
      email.trim(),
      JSON.stringify(photoUrls)
    );

    res.status(201).json({ message: 'Review submitted for moderation' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const checkAdmin = (req, res, next) => {
  if (req.headers['x-admin-password'] !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
};

app.get('/api/admin/reviews', checkAdmin, (req, res) => {
  const rows = db.prepare('SELECT * FROM reviews ORDER BY createdAt DESC').all();
  res.json({ reviews: rows.map(r => ({ ...r, photos: JSON.parse(r.photos || '[]') })) });
});

app.patch('/api/admin/reviews/:id', checkAdmin, (req, res) => {
  const { status, verified, type } = req.body;
  const { id } = req.params;
  db.prepare(`
    UPDATE reviews 
    SET status = COALESCE(?, status), 
        verified = COALESCE(?, verified),
        type = COALESCE(?, type)
    WHERE id = ?
  `).run(status, verified !== undefined ? (verified ? 1 : 0) : null, type, id);
  res.json({ success: true });
});

app.delete('/api/admin/reviews/:id', checkAdmin, (req, res) => {
  db.prepare('DELETE FROM reviews WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'admin.html'));
});

app.listen(PORT, () => console.log('VibeVastr Review Server running on port ' + PORT));