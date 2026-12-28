const express = require('express');
const cors = require('cors');
const multer = require('multer');
const { createClient } = require('@supabase/supabase-js');

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
const ADMIN_PASS = process.env.ADMIN_PASSWORD || 'vibe@vastr1234';

app.use(cors());
app.use(express.json());

// 1. Get Approved Product Reviews
app.get('/api/reviews', async (req, res) => {
  const { productId } = req.query;
  const { data, error } = await supabase
    .from('reviews')
    .select('id, rating, title, body, customer_name, photos, verified, created_at')
    .eq('type', 'product')
    .eq('product_id', productId)
    .eq('status', 'approved')
    .order('created_at', { ascending: false });

  if (error) return res.status(500).json({ error: error.message });
  res.json({ reviews: data });
});

// 2. Get Approved Store Reviews
app.get('/api/store-reviews', async (req, res) => {
  const { data, error } = await supabase
    .from('reviews')
    .select('id, rating, title, body, customer_name, photos, verified, created_at')
    .eq('type', 'store')
    .eq('status', 'approved')
    .order('created_at', { ascending: false });

  if (error) return res.status(500).json({ error: error.message });
  res.json({ reviews: data });
});

// 3. Submit New Review (With Photo Upload)
app.post('/api/reviews', upload.array('photos', 3), async (req, res) => {
  try {
    const { type, rating, title, body, customerName, email, productId, productTitle, productHandle } = req.body;
    const photoUrls = [];

    if (req.files && req.files.length > 0) {
      for (const file of req.files) {
        const fileName = `${Date.now()}-${Math.random().toString(36).slice(2)}.${file.originalname.split('.').pop()}`;
        const { error: upErr } = await supabase.storage
          .from('review-photos')
          .upload(fileName, file.buffer, { contentType: file.mimetype });

        if (!upErr) {
          const { data: pub } = supabase.storage.from('review-photos').getPublicUrl(fileName);
          photoUrls.push(pub.publicUrl);
        }
      }
    }

    const { error } = await supabase.from('reviews').insert([{
      type: type || 'product',
      product_id: productId,
      product_title: productTitle,
      product_handle: productHandle,
      rating: Number(rating),
      title,
      body,
      customer_name: customerName,
      email,
      photos: photoUrls,
      status: 'pending'
    }]);

    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. Admin API
const checkAuth = (req, res, next) => {
  if (req.headers['x-admin-pass'] !== ADMIN_PASS) return res.status(401).json({ error: 'Unauthorized' });
  next();
};

app.get('/api/admin/reviews', checkAuth, async (req, res) => {
  const { data, error } = await supabase.from('reviews').select('*').order('created_at', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  res.json({ reviews: data });
});

app.patch('/api/admin/reviews/:id', checkAuth, async (req, res) => {
  const { status, verified } = req.body;
  const updates = {};
  if (status !== undefined) updates.status = status;
  if (verified !== undefined) updates.verified = verified;

  const { error } = await supabase.from('reviews').update(updates).eq('id', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ ok: true });
});

app.delete('/api/admin/reviews/:id', checkAuth, async (req, res) => {
  const { error } = await supabase.from('reviews').delete().eq('id', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ ok: true });
});

// 5. Built-in Admin Dashboard UI at /admin
app.get('/admin', (req, res) => {
  res.send(`<!DOCTYPE html>
<html>
<head>
  <title>VibeVastr Review Admin</title>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    body { font-family: system-ui, sans-serif; background: #0a0a0a; color: #eee; max-width: 960px; margin: 0 auto; padding: 24px; }
    .card { background: #161616; border: 1px solid #333; border-radius: 10px; padding: 16px; margin-bottom: 14px; }
    .row { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; }
    button { padding: 7px 14px; border-radius: 6px; border: 0; cursor: pointer; font-weight: 600; }
    .btn-approve { background: #16a34a; color: #fff; }
    .btn-reject { background: #ca8a04; color: #fff; }
    .btn-del { background: #dc2626; color: #fff; }
    .btn-ver { background: #2563eb; color: #fff; }
    .badge { padding: 3px 8px; border-radius: 99px; font-size: 12px; background: #333; }
    .approved { background: #14532d; color: #86efac; }
    .pending { background: #713f12; color: #fde047; }
    img { width: 60px; height: 60px; object-fit: cover; border-radius: 6px; margin-right: 8px; }
  </style>
</head>
<body>
  <h2>VibeVastr Review Moderation</h2>
  <div id="login">
    <input type="password" id="pass" placeholder="Admin Password" style="padding:8px;border-radius:6px;border:1px solid #444;background:#111;color:#fff;">
    <button onclick="load()" class="btn-ver">Login</button>
  </div>
  <div id="list" style="margin-top:20px;"></div>
  <script>
    let pass = localStorage.getItem('vv_admin_pass') || '';
    if (pass) { document.getElementById('pass').value = pass; load(); }

    async function load() {
      pass = document.getElementById('pass').value;
      const res = await fetch('/api/admin/reviews', { headers: { 'x-admin-pass': pass } });
      if (!res.ok) return alert('Wrong password');
      localStorage.setItem('vv_admin_pass', pass);
      document.getElementById('login').style.display = 'none';
      const { reviews } = await res.json();
      document.getElementById('list').innerHTML = reviews.map(r => \`
        <div class="card">
          <div class="row">
            <div>
              <strong>\${'★'.repeat(r.rating)}</strong> — <b>\${r.title}</b>
              <span class="badge \${r.status}">\${r.status.toUpperCase()}</span>
              \${r.verified ? '<span class="badge approved">✓ Verified</span>' : ''}
              <div style="font-size:13px;color:#aaa;margin-top:4px;">
                By \${r.customer_name} (\${r.email}) · \${r.type === 'product' ? r.product_title : 'Store Review'}
              </div>
            </div>
            <div>
              <button class="btn-approve" onclick="upd('\${r.id}', {status:'approved'})">Approve</button>
              <button class="btn-ver" onclick="upd('\${r.id}', {verified:\${!r.verified}})">Toggle Verified</button>
              <button class="btn-reject" onclick="upd('\${r.id}', {status:'pending'})">Hide</button>
              <button class="btn-del" onclick="del('\${r.id}')">Delete</button>
            </div>
          </div>
          <p style="margin:10px 0;">\${r.body}</p>
          <div>\${(r.photos||[]).map(u => \`<a href="\${u}" target="_blank"><img src="\${u}"></a>\`).join('')}</div>
        </div>
      \`).join('');
    }
    async function upd(id, body) {
      await fetch('/api/admin/reviews/' + id, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-admin-pass': pass },
        body: JSON.stringify(body)
      });
      load();
    }
    async function del(id) {
      if (!confirm('Delete permanently?')) return;
      await fetch('/api/admin/reviews/' + id, { method: 'DELETE', headers: { 'x-admin-pass': pass } });
      load();
    }
  </script>
</body>
</html>`);
});

app.listen(process.env.PORT || 3000, () => console.log('VibeVastr Reviews running'));
