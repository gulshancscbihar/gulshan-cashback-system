require("dotenv").config();
const express = require("express");
const session = require("express-session");
const Database = require("better-sqlite3");
const QRCode = require("qrcode");
const path = require("path");

const app = express();
app.set("trust proxy", 1);
const db = new Database("gulshan.sqlite");
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "change-this-password";

db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL,
  amount REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reward INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reviewed_at TEXT,
  FOREIGN KEY(customer_id) REFERENCES customers(id)
);
`);
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(session({
  secret: process.env.SESSION_SECRET || "please-change-this-session-secret",
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" }
}));
app.use(express.static(__dirname));
app.get("/scan", (req, res) => res.sendFile(path.join(__dirname, "index.html")));
app.get("/", (req, res) => res.sendFile(path.join(__dirname, "index.html")));
function admin(req, res, next) {
  if (!req.session.admin) return res.status(401).json({ error: "Admin login required" });
  next();
}
function drawReward() {
  // Weighted draw: ₹20 and ₹30 are most common; ₹10 and ₹50 are occasional.
  const n = Math.random() * 100;
  if (n < 10) return 10;
  if (n < 45) return 20;
  if (n < 85) return 30;
  return 50;
}
function visitCount(customerId) {
  return db.prepare("SELECT COUNT(*) AS n FROM visits WHERE customer_id=? AND status='approved'").get(customerId).n;
}
function safeCustomer(phone) {
  return db.prepare("SELECT * FROM customers WHERE phone=?").get(phone);
}

app.get("/api/qr", async (req, res) => {
  const base = (process.env.BASE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
  try {
    const data = await QRCode.toDataURL(`${base}/scan`, { width: 700, margin: 2 });
    res.json({ data, url: `${base}/scan` });
  } catch { res.status(500).json({ error: "QR could not be created" }); }
});

app.post("/api/visit", (req, res) => {
  const name = String(req.body.name || "").trim().slice(0, 80);
  const phone = String(req.body.phone || "").replace(/\D/g, "");
  const amount = Number(req.body.amount);
  if (name.length < 2 || !/^[6-9]\d{9}$/.test(phone) || !Number.isFinite(amount) || amount <= 100) {
    return res.status(400).json({ error: "नाम, सही 10 अंकों का मोबाइल नंबर और ₹100 से अधिक का बिल जरूरी है।" });
  }
  let customer = safeCustomer(phone);
  if (!customer) {
    const info = db.prepare("INSERT INTO customers(name,phone) VALUES(?,?)").run(name, phone);
    customer = db.prepare("SELECT * FROM customers WHERE id=?").get(info.lastInsertRowid);
  } else {
    db.prepare("UPDATE customers SET name=? WHERE id=?").run(name, customer.id);
  }
  const pending = db.prepare("SELECT id FROM visits WHERE customer_id=? AND status='pending'").get(customer.id);
  if (pending) return res.status(409).json({ error: "आपकी एक विजिट पहले से Admin Approval के लिए भेजी गई है।" });
  const info = db.prepare("INSERT INTO visits(customer_id,amount) VALUES(?,?)").run(customer.id, amount);
  res.json({ ok: true, message: "Request भेज दी गई है। Admin के Accept करने के बाद ही विजिट गिनी जाएगी।", requestId: info.lastInsertRowid });
});

app.post("/api/admin/login", (req, res) => {
  if (String(req.body.password || "") !== ADMIN_PASSWORD) return res.status(401).json({ error: "गलत पासवर्ड" });
  req.session.admin = true;
  res.json({ ok: true });
});
app.post("/api/admin/logout", admin, (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});
app.get("/api/admin/summary", admin, (req, res) => {
  const customers = db.prepare("SELECT COUNT(*) n FROM customers").get().n;
  const visits = db.prepare("SELECT COUNT(*) n FROM visits WHERE status='approved'").get().n;
  const pending = db.prepare("SELECT COUNT(*) n FROM visits WHERE status='pending'").get().n;
  const paid = db.prepare("SELECT COALESCE(SUM(reward),0) n FROM visits WHERE status='approved' AND reward IS NOT NULL").get().n;
  res.json({ customers, visits, pending, paid });
});
app.get("/api/admin/pending", admin, (req, res) => {
  res.json(db.prepare(`
    SELECT v.id, c.name, c.phone, v.amount, v.created_at
    FROM visits v JOIN customers c ON c.id=v.customer_id
    WHERE v.status='pending' ORDER BY v.id DESC
  `).all());
});
app.post("/api/admin/visit/:id/approve", admin, (req, res) => {
  const id = Number(req.params.id);
  const visit = db.prepare("SELECT * FROM visits WHERE id=? AND status='pending'").get(id);
  if (!visit) return res.status(404).json({ error: "Pending request नहीं मिली" });
  const before = visitCount(visit.customer_id);
  const reward = ((before + 1) % 5 === 0) ? drawReward() : null;
  db.prepare("UPDATE visits SET status='approved', reward=?, reviewed_at=CURRENT_TIMESTAMP WHERE id=?").run(reward, id);
  const total = before + 1;
  res.json({ ok: true, approvedVisit: total, reward, message: reward ? `ग्राहक को ₹${reward} Cashback मिला।` : "विजिट Accept हो गई।" });
});
app.post("/api/admin/visit/:id/reject", admin, (req, res) => {
  const result = db.prepare("UPDATE visits SET status='rejected', reviewed_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending'").run(Number(req.params.id));
  if (!result.changes) return res.status(404).json({ error: "Pending request नहीं मिली" });
  res.json({ ok: true });
});
app.get("/api/admin/customers", admin, (req, res) => {
  res.json(db.prepare(`
    SELECT c.id,c.name,c.phone,c.created_at,
      (SELECT COUNT(*) FROM visits v WHERE v.customer_id=c.id AND v.status='approved') visits,
      (SELECT COALESCE(SUM(reward),0) FROM visits v WHERE v.customer_id=c.id AND v.status='approved') cashback
    FROM customers c ORDER BY c.id DESC
  `).all());
});
app.get("/api/customer/:phone", (req, res) => {
  const phone = String(req.params.phone).replace(/\D/g, "");
  if (!/^[6-9]\d{9}$/.test(phone)) return res.status(400).json({ error: "Invalid phone" });
  const c = safeCustomer(phone);
  if (!c) return res.json({ found: false });
  const approved = visitCount(c.id);
  const pending = db.prepare("SELECT COUNT(*) n FROM visits WHERE customer_id=? AND status='pending'").get(c.id).n;
  const cashback = db.prepare("SELECT COALESCE(SUM(reward),0) n FROM visits WHERE customer_id=? AND status='approved'").get(c.id).n;
  res.json({ found: true, name: c.name, visits: approved, nextRewardIn: 5 - (approved % 5), pending, cashback });
});

app.listen(PORT, () => console.log(`Gulshan Cashback running on port ${PORT}`));
