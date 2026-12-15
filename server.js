require("dotenv").config();
const express = require("express");
const session = require("express-session");
const QRCode = require("qrcode");
const path = require("path");

const app = express();
app.set("trust proxy", 1);

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "change-this-password";
const SHEET_URL = process.env.SHEET_URL;

app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(session({
  secret: process.env.SESSION_SECRET || "please-change-this-session-secret",
  resave: false,
  saveUninitialized: false,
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
  const n = Math.random() * 100;
  if (n < 10) return 10;
  if (n < 45) return 20;
  if (n < 85) return 30;
  return 50;
}

async function getAllVisits() {
  if (!SHEET_URL) throw new Error("SHEET_URL missing in Render Environment");
  const response = await fetch(SHEET_URL, { redirect: "follow" });
  const data = await response.json();
  return Array.isArray(data) ? data : [];
}

async function postToSheet(payload) {
  if (!SHEET_URL) throw new Error("SHEET_URL missing in Render Environment");
  const response = await fetch(SHEET_URL, {
    method: "POST",
    redirect: "follow",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload)
  });
  return await response.json();
}

app.get("/api/qr", async (req, res) => {
  const base = (process.env.BASE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
  try {
    const data = await QRCode.toDataURL(`${base}/scan`, { width: 700, margin: 2 });
    res.json({ data, url: `${base}/scan` });
  } catch {
    res.status(500).json({ error: "QR could not be created" });
  }
});

app.post("/api/visit", async (req, res) => {
  try {
    const name = String(req.body.name || "").trim().slice(0, 80);
    const phone = String(req.body.phone || "").replace(/\D/g, "");
    const amount = Number(req.body.amount);

    if (name.length < 2 || !/^[6-9]\d{9}$/.test(phone) || !Number.isFinite(amount) || amount <= 100) {
      return res.status(400).json({ error: "नाम, सही 10 अंकों का मोबाइल नंबर और ₹100 से अधिक का बिल जरूरी है।" });
    }

    const visits = await getAllVisits();
    const pending = visits.find(v => String(v.phone) === phone && v.status === "pending");
    if (pending) {
      return res.status(409).json({ error: "आपकी एक विजिट पहले से Admin Approval के लिए भेजी गई है।" });
    }

    const result = await postToSheet({ name, phone, amount });
    res.json({
      ok: true,
      message: "Request भेज दी गई है। Admin के Accept करने के बाद ही विजिट गिनी जाएगी।",
      requestId: result.id
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "डेटा सेव करने में समस्या आई, कृपया पुनः प्रयास करें।" });
  }
});

app.post("/api/admin/login", (req, res) => {
  if (String(req.body.password || "") !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: "गलत पासवर्ड" });
  }
  req.session.admin = true;
  res.json({ ok: true });
});

app.post("/api/admin/logout", admin, (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get("/api/admin/summary", admin, async (req, res) => {
  try {
    const visits = await getAllVisits();
    const uniquePhones = new Set(visits.map(v => String(v.phone)));
    const approvedVisits = visits.filter(v => v.status === "approved");
    const pendingVisits = visits.filter(v => v.status === "pending");
    const paid = approvedVisits.reduce((sum, v) => sum + (Number(v.reward) || 0), 0);

    res.json({
      customers: uniquePhones.size,
      visits: approvedVisits.length,
      pending: pendingVisits.length,
      paid
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Summary load error" });
  }
});

app.get("/api/admin/pending", admin, async (req, res) => {
  try {
    const visits = await getAllVisits();
    const pending = visits
      .filter(v => v.status === "pending")
      .reverse()
      .map(v => ({
        id: v.id,
        name: v.name,
        phone: v.phone,
        amount: v.amount,
        created_at: v.created_at
      }));
    res.json(pending);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Pending list error" });
  }
});

app.post("/api/admin/visit/:id/approve", admin, async (req, res) => {
  try {
    const id = String(req.params.id);
    const visits = await getAllVisits();
    const visit = visits.find(v => String(v.id) === id && v.status === "pending");
    if (!visit) return res.status(404).json({ error: "Pending request नहीं मिली" });

    const before = visits.filter(v => String(v.phone) === String(visit.phone) && v.status === "approved").length;
    const reward = ((before + 1) % 5 === 0) ? drawReward() : null;

    await postToSheet({
      action: "updateStatus",
      id,
      status: "approved",
      reward
    });

    const total = before + 1;
    res.json({
      ok: true,
      approvedVisit: total,
      reward,
      message: reward ? `ग्राहक को ₹${reward} Cashback मिला।` : "विजिट Accept हो गई।"
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Approve करने में दिक्कत आई" });
  }
});

app.post("/api/admin/visit/:id/reject", admin, async (req, res) => {
  try {
    const id = String(req.params.id);
    const visits = await getAllVisits();
    const visit = visits.find(v => String(v.id) === id && v.status === "pending");
    if (!visit) return res.status(404).json({ error: "Pending request नहीं मिली" });

    await postToSheet({
      action: "updateStatus",
      id,
      status: "rejected"
    });

    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Reject करने में दिक्कत आई" });
  }
});

app.get("/api/admin/customers", admin, async (req, res) => {
  try {
    const visits = await getAllVisits();
    const map = new Map();

    for (const v of visits) {
      const phone = String(v.phone);
      if (!map.has(phone)) {
        map.set(phone, {
          id: v.id,
          name: v.name,
          phone,
          created_at: v.created_at,
          visits: 0,
          cashback: 0
        });
      }
      const cust = map.get(phone);
      cust.name = v.name;
      if (v.status === "approved") {
        cust.visits += 1;
        cust.cashback += Number(v.reward) || 0;
      }
    }

    res.json(Array.from(map.values()).reverse());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Customers load error" });
  }
});

app.get("/api/customer/:phone", async (req, res) => {
  try {
    const phone = String(req.params.phone).replace(/\D/g, "");
    if (!/^[6-9]\d{9}$/.test(phone)) return res.status(400).json({ error: "Invalid phone" });

    const visits = await getAllVisits();
    const userVisits = visits.filter(v => String(v.phone) === phone);
    if (userVisits.length === 0) return res.json({ found: false });

    const latestName = userVisits[userVisits.length - 1].name;
    const approved = userVisits.filter(v => v.status === "approved").length;
    const pending = userVisits.filter(v => v.status === "pending").length;
    const cashback = userVisits
      .filter(v => v.status === "approved")
      .reduce((sum, v) => sum + (Number(v.reward) || 0), 0);

    res.json({
      found: true,
      name: latestName,
      visits: approved,
      nextRewardIn: 5 - (approved % 5),
      pending,
      cashback
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Customer check error" });
  }
});

app.listen(PORT, () => console.log(`Gulshan Cashback running on port ${PORT}`));
