const $ = s => document.querySelector(s);

async function api(url, opts = {}) {
  const r = await fetch(url, {
    credentials: "same-origin",
    ...opts,
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) }
  });
  const j = await r.json();
  if (!r.ok) throw Error(j.error || "Error");
  return j;
}

function showError(el, e) {
  el.textContent = e.message;
  el.className = "message bad";
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

async function load() {
  try {
    const s = await api("/api/admin/summary");
    if ($("#stats")) {
      $("#stats").innerHTML = [
        ["कुल ग्राहक", s.customers],
        ["Approved विजिट", s.visits],
        ["Pending Request", s.pending],
        ["दिया गया Cashback", "₹" + s.paid]
      ].map(x => `<div class="stat">${x[0]}<b>${x[1]}</b></div>`).join("");
    }
  } catch (e) {
    console.error("Summary error:", e);
  }

  try {
    const p = await api("/api/admin/pending");
    $("#pending").innerHTML = p.length
      ? p.map(x => `
          <div class="request">
            <b>${esc(x.name)}</b> · ${esc(x.phone)}<br>
            बिल: ₹${x.amount} · Request #${x.id}
            <div class="actions">
              <button onclick="approve(${x.id})">Accept</button>
              <button class="reject" onclick="reject(${x.id})">Reject</button>
            </div>
          </div>`).join("")
      : "कोई Pending Request नहीं है।";
  } catch (e) {
    $("#pending").innerHTML = `<span style="color:red;">डेटा लोड नहीं हुआ (${esc(e.message)})। कृपया Logout करके फिर से Login करें।</span>`;
  }

  try {
    const c = await api("/api/admin/customers");
    $("#customers").innerHTML = c.length
      ? c.map(x => `
          <div class="customer">
            <b>${esc(x.name)}</b> · ${esc(x.phone)}<br>
            Approved विजिट: ${x.visits} · Cashback: ₹${x.cashback}
          </div>`).join("")
      : "अभी ग्राहक नहीं हैं।";
  } catch (e) {
    $("#customers").innerHTML = "ग्राहक सूची लोड नहीं हुई।";
  }
}

window.approve = async id => {
  try {
    const r = await api(`/api/admin/visit/${id}/approve`, { method: "POST" });
    alert(r.message);
    load();
  } catch (e) {
    alert(e.message);
  }
};

window.reject = async id => {
  if (!confirm("इस Request को Reject करें?")) return;
  try {
    await api(`/api/admin/visit/${id}/reject`, { method: "POST" });
    load();
  } catch (e) {
    alert(e.message);
  }
};

$("#loginForm").addEventListener("submit", async e => {
  e.preventDefault();
  try {
    await api("/api/admin/login", {
      method: "POST",
      body: JSON.stringify(Object.fromEntries(new FormData(e.target)))
    });
    $("#loginPanel").hidden = true;
    $("#dashboard").hidden = false;
    load();
  } catch (err) {
    showError($("#loginMsg"), err);
  }
});

$("#logout").onclick = async () => {
  await api("/api/admin/logout", { method: "POST" });
  location.reload();
};
