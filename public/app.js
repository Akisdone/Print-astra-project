// =====================================================
// Print Astra frontend: talks to the FastAPI backend
// =====================================================

// ---- Theme (runs immediately to avoid flashing) ----
const savedTheme = localStorage.getItem("printAstraTheme") || "blue-grey-light";
document.documentElement.setAttribute("data-theme", savedTheme);

// ---- Helpers ----
function jsonOptions(method, body) {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

async function api(path, options = {}) {
  const res = await fetch(path, options);
  let data = null;
  try { data = await res.json(); } catch (e) { /* no JSON body */ }
  if (!res.ok) {
    let msg = "Something went wrong. Please try again.";
    if (data && typeof data.detail === "string") msg = data.detail;
    else if (data && Array.isArray(data.detail) && data.detail.length) msg = data.detail[0].msg || msg;
    throw new Error(msg);
  }
  return data;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

const money = (n) => `Rs.${Number(n || 0).toFixed(2)}`;

function getUser() {
  return {
    id: localStorage.getItem("userId"),
    name: localStorage.getItem("userName") || "",
    role: localStorage.getItem("userRole") || "",
  };
}

function saveUser(data) {
  localStorage.setItem("userId", data.user_id);
  localStorage.setItem("userName", data.username);
  localStorage.setItem("userRole", data.role);
}

function clearUser() {
  ["userId", "userName", "userRole"].forEach(k => localStorage.removeItem(k));
}

function requireLogin(role) {
  const user = getUser();
  if (!user.id) { location.replace("login.html"); return false; }
  if (role && user.role !== role) {
    alert("This page is for staff only.");
    location.replace("order.html");
    return false;
  }
  return true;
}

const STATUS_INFO = {
  "Pending":          { pill: "pill-pending",  tracker: ["current", "", ""],         note: "Waiting in the queue." },
  "Printing":         { pill: "pill-printing", tracker: ["done", "current", ""],     note: "Your document is being printed." },
  "Ready for Pickup": { pill: "pill-ready",    tracker: ["done", "done", "current"], ready: true },
  "Completed":        { pill: "pill-done",     tracker: ["done", "done", "done"],    ready: true, note: "Collected. Thank you!" },
  "Canceled":         { pill: "pill-hold",     tracker: ["current", "", ""],         hold: true,  note: "This order was canceled." },
};
const ALL_STATUSES = Object.keys(STATUS_INFO);

// ---- Admin dashboard (top-level so buttons can call it) ----
async function loadAdminQueue() {
  const body = document.getElementById("admin-queue-body");
  if (!body) return;
  try {
    const { queue } = await api("/api/admin/queue");

    const done = queue.filter(o => o.status === "Completed");
    const printed = queue.filter(o => o.status === "Ready for Pickup" || o.status === "Completed");
    const active = queue.filter(o => o.status === "Pending" || o.status === "Printing");

    document.getElementById("stat-revenue").textContent = money(done.reduce((s, o) => s + o.total_cost, 0));
    document.getElementById("stat-pages").textContent = printed.reduce((s, o) => s + o.page_count * o.copies, 0);
    document.getElementById("stat-orders").textContent = queue.length;
    document.getElementById("stat-queue").textContent = active.length;

    if (queue.length === 0) {
      body.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--muted);padding:24px;">No orders in the queue.</td></tr>`;
      return;
    }

    body.innerHTML = queue.map(o => {
      const info = STATUS_INFO[o.status] || STATUS_INFO["Pending"];
      const options = ALL_STATUSES.map(s =>
        `<option value="${escapeHtml(s)}" ${s === o.status ? "selected" : ""}>${escapeHtml(s)}</option>`
      ).join("");
      return `
        <tr>
          <td class="pos">${escapeHtml(o.queue_token)}</td>
          <td>${escapeHtml(o.student_name)}<br><small class="muted">${escapeHtml(o.roll_number || "")}</small></td>
          <td><strong>${escapeHtml(o.file_name)}</strong><br>
              <small class="muted">${escapeHtml(o.paper_size)}, ${o.color_mode === "Color" ? "Color" : "B&W"}, ${o.is_duplex ? "Duplex" : "Single-sided"}</small></td>
          <td>${o.copies} copy/copies<br><small class="muted">${o.page_count} pages</small></td>
          <td>${money(o.total_cost)}</td>
          <td><span class="pill ${info.pill}">${escapeHtml(o.status)}</span></td>
          <td>
            <div style="display:flex;gap:6px;align-items:center;">
              <select class="status-select" id="status-select-${o.request_id}">${options}</select>
              <button class="btn btn-sm btn-marigold" onclick="updateOrderStatus(${o.request_id})">Update</button>
            </div>
          </td>
        </tr>`;
    }).join("");
  } catch (err) {
    body.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--danger-text);padding:24px;">${escapeHtml(err.message)}</td></tr>`;
  }
}

window.updateOrderStatus = async function (requestId) {
  const select = document.getElementById(`status-select-${requestId}`);
  if (!select) return;
  try {
    await api(`/api/admin/requests/${requestId}/status`, jsonOptions("PATCH", { status: select.value }));
    await loadAdminQueue();
  } catch (err) {
    alert(err.message);
  }
};

// ---- Page setup ----
document.addEventListener("DOMContentLoaded", () => {

  // Theme toggle
  const toggleBtn = document.getElementById("theme-toggle");
  if (toggleBtn) {
    toggleBtn.textContent = savedTheme === "blue-grey-dark" ? "☀️" : "🌙";
    toggleBtn.addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme");
      const next = current === "blue-grey-dark" ? "blue-grey-light" : "blue-grey-dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("printAstraTheme", next);
      toggleBtn.textContent = next === "blue-grey-dark" ? "☀️" : "🌙";
    });
  }

  // Log out links clear the saved login
  document.querySelectorAll("nav a").forEach(a => {
    if (a.textContent.trim().toLowerCase() === "log out") a.addEventListener("click", clearUser);
  });

  // ---- Login ----
  const loginForm = document.getElementById("login-form");
  if (loginForm) {
    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("form-error");
      errEl.textContent = "";
      try {
        const data = await api("/api/auth/login", jsonOptions("POST", {
          username: document.getElementById("email").value.trim(),
          password: document.getElementById("password").value,
        }));
        saveUser(data);
        location.href = data.role === "admin" ? "staff.html" : "order.html";
      } catch (err) {
        errEl.textContent = err.message;
      }
    });
  }

  // ---- Register ----
  const registerForm = document.getElementById("register-form");
  if (registerForm) {
    registerForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const errEl = document.getElementById("form-error");
      errEl.textContent = "";
      const password = document.getElementById("password1").value;
      if (password !== document.getElementById("password2").value) {
        errEl.textContent = "Passwords do not match.";
        return;
      }
      try {
        const data = await api("/api/auth/register", jsonOptions("POST", {
          username: document.getElementById("name").value.trim(),
          email: document.getElementById("email").value.trim(),
          password: password,
        }));
        saveUser(data);
        location.href = "order.html";
      } catch (err) {
        errEl.textContent = err.message;
      }
    });
  }

  // ---- New order ----
  const orderForm = document.getElementById("order-form");
  if (orderForm && requireLogin()) {
    const pagesInput = document.getElementById("pages");
    const copiesInput = document.getElementById("copies");
    const paperSelect = document.getElementById("paper");
    const duplexCheckbox = document.getElementById("duplex");
    const colorRadio = document.getElementById("color-color");
    const totalEl = document.getElementById("total");
    const breakdownEl = document.getElementById("breakdown");
    const fileInput = document.getElementById("file");
    const fileNameEl = document.getElementById("file-name");
    const errorEl = document.getElementById("order-error");
    const submitBtn = orderForm.querySelector('button[type="submit"]');
    let documentId = null;
    let estimateSeq = 0;
    let estimateTimer = null;

    function readOptions() {
      return {
        pages: parseInt(pagesInput.value) || 1,
        copies: parseInt(copiesInput.value) || 1,
        paper: paperSelect.value,
        isColor: colorRadio.checked,
        isDuplex: duplexCheckbox.checked,
      };
    }

    async function updateEstimate() {
      const o = readOptions();
      breakdownEl.textContent =
        `${o.pages} page(s) × ${o.copies} copy/copies (${o.paper}, ${o.isColor ? "Color" : "B&W"}, ${o.isDuplex ? "Duplex" : "Single-sided"})`;
      const seq = ++estimateSeq;
      try {
        const r = await api("/api/calculate-cost", jsonOptions("POST", {
          page_count: o.pages,
          paper_size: o.paper,
          color_mode: o.isColor ? "Color" : "BW",
          is_duplex: o.isDuplex,
          copies: o.copies,
        }));
        if (seq === estimateSeq) totalEl.textContent = money(r.total_cost_inr);
      } catch (err) {
        if (seq === estimateSeq) totalEl.textContent = "Rs.--";
      }
    }

    function scheduleEstimate() {
      clearTimeout(estimateTimer);
      estimateTimer = setTimeout(updateEstimate, 300);
    }

    [pagesInput, copiesInput, paperSelect, duplexCheckbox].forEach(el => {
      el.addEventListener("input", scheduleEstimate);
      el.addEventListener("change", scheduleEstimate);
    });
    document.querySelectorAll('input[name="color"]').forEach(el => el.addEventListener("change", scheduleEstimate));

    // Upload as soon as a file is chosen so we get the real page count
    fileInput.addEventListener("change", async () => {
      documentId = null;
      errorEl.textContent = "";
      const file = fileInput.files[0];
      if (!file) return;

      if (file.size > 4 * 1024 * 1024) {
        errorEl.textContent = "File is too large. Maximum size is 4 MB.";
        fileInput.value = "";
        return;
      }

      submitBtn.disabled = true;
      fileNameEl.textContent = `${file.name} (uploading...)`;
      try {
        const fd = new FormData();
        fd.append("user_id", getUser().id);
        fd.append("file", file);
        const data = await api("/api/upload", { method: "POST", body: fd });
        documentId = data.document_id;
        pagesInput.value = data.page_count;
        pagesInput.readOnly = true;
        fileNameEl.textContent = `${file.name} (${data.page_count} pages)`;
        updateEstimate();
      } catch (err) {
        errorEl.textContent = err.message;
        fileNameEl.textContent = "No file chosen (Max size: 4 MB)";
        fileInput.value = "";
      } finally {
        submitBtn.disabled = false;
      }
    });

    orderForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      errorEl.textContent = "";
      if (!documentId) {
        errorEl.textContent = "Please choose a PDF and wait for the upload to finish.";
        return;
      }
      const o = readOptions();
      submitBtn.disabled = true;
      try {
        await api("/api/requests/submit", jsonOptions("POST", {
          student_id: Number(getUser().id),
          document_id: documentId,
          paper_size: o.paper,
          color_mode: o.isColor ? "Color" : "BW",
          orientation: "Portrait",
          copies: o.copies,
          is_duplex: o.isDuplex,
        }));
        location.href = "order.html?success=true";
      } catch (err) {
        errorEl.textContent = err.message;
        submitBtn.disabled = false;
      }
    });

    updateEstimate();
  }

  // ---- Student orders list ----
  const orderListContainer = document.getElementById("dynamic-order-list");
  if (orderListContainer && requireLogin()) {
    if (new URLSearchParams(window.location.search).get("success") === "true") {
      const banner = document.getElementById("placed-banner");
      if (banner) banner.hidden = false;
    }

    window.allStudentOrders = [];

    window.renderOrdersList = function (filterType = "ALL") {
      let orders = window.allStudentOrders;
      if (filterType === "PENDING") {
        orders = orders.filter(o => o.status === "Pending" || o.status === "Printing");
      } else if (filterType.toLowerCase().startsWith("ready")) {
        orders = orders.filter(o => o.status === "Ready for Pickup");
      }

      if (orders.length === 0) {
        orderListContainer.innerHTML =
          `<li class="card" style="text-align:center;color:var(--muted);padding:24px;">No orders found.</li>`;
        return;
      }

      orderListContainer.innerHTML = orders.map(o => {
        const info = STATUS_INFO[o.status] || STATUS_INFO["Pending"];
        const note = o.status === "Ready for Pickup"
          ? `Your pages are waiting at the counter. Show token ${o.queue_token} when you collect them.`
          : info.note;
        const meta = `${o.page_count} pages, ${o.paper_size}, ${o.color_mode === "Color" ? "color" : "black and white"}, ` +
                     `${o.is_duplex ? "double-sided" : "single-sided"}, ${o.copies} copy/copies`;
        const trackerClass = info.ready ? "is-ready" : (info.hold ? "is-hold" : "");
        return `
          <li class="order">
            <div class="order-top">
              <h2 class="order-token">${escapeHtml(o.queue_token)}</h2>
              <span class="pill ${info.pill}">${escapeHtml(o.status)}</span>
            </div>
            <p class="order-meta"><strong>${escapeHtml(o.file_name)}</strong>, ${escapeHtml(meta)}. Total <strong>${money(o.total_cost)}</strong>, pay at pickup.</p>
            <ol class="tracker ${trackerClass}" aria-label="Order progress">
              <li class="${info.tracker[0]}">Pending</li>
              <li class="${info.tracker[1]}">Printing</li>
              <li class="${info.tracker[2]}">Ready for pickup</li>
            </ol>
            <p class="order-note ${info.hold ? "hold" : ""}">${escapeHtml(note)}</p>
          </li>`;
      }).join("");
    };

    window.filterOrders = function (type) { window.renderOrdersList(type); };

    orderListContainer.innerHTML =
      `<li class="card" style="text-align:center;color:var(--muted);padding:24px;">Loading your orders...</li>`;
    api(`/api/requests/my-orders/${getUser().id}`)
      .then(data => { window.allStudentOrders = data.orders; window.renderOrdersList("ALL"); })
      .catch(err => {
        orderListContainer.innerHTML =
          `<li class="card" style="text-align:center;color:var(--danger-text);padding:24px;">${escapeHtml(err.message)}</li>`;
      });
  }

  // ---- Admin dashboard ----
  if (document.getElementById("admin-queue-body") && requireLogin("admin")) {
    const welcome = document.getElementById("admin-welcome-text");
    if (welcome) {
      welcome.textContent = `Welcome back, ${getUser().name || "Admin"}! Monitor live print queues, update job statuses, and track revenue analytics.`;
    }
    loadAdminQueue();
  }

  // ---- Profile page ----
  const profileName = document.getElementById("profile-name");
  if (profileName && requireLogin()) profileName.value = getUser().name;
});