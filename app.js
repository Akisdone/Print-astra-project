// --- Theme setup (runs immediately to prevent light mode flashing) ---
const savedTheme = localStorage.getItem("printAstraTheme") || "blue-grey-light";
document.documentElement.setAttribute("data-theme", savedTheme);

document.addEventListener("DOMContentLoaded", () => {
  // --- Theme Toggle Handler ---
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

  // --- Order Form & Calculation Logic ---
  const orderForm = document.getElementById("order-form");
  if (orderForm) {
    const pagesInput = document.getElementById("pages");
    const copiesInput = document.getElementById("copies");
    const paperSelect = document.getElementById("paper");
    const duplexCheckbox = document.getElementById("duplex");
    const totalEl = document.getElementById("total");
    const breakdownEl = document.getElementById("breakdown");
    const fileInput = document.getElementById("file");
    const fileNameEl = document.getElementById("file-name");

    const rates = {
      A4: { bw: 2.00, bwDuplex: 1.50, color: 8.00, colorDuplex: 7.00 },
      A3: { bw: 5.00, bwDuplex: 4.00, color: 15.00, colorDuplex: 13.00 }
    };

    function calculateTotal() {
      const pages = parseInt(pagesInput.value) || 1;
      const copies = parseInt(copiesInput.value) || 1;
      const paper = paperSelect.value;
      const isColor = document.getElementById("color-color") ? document.getElementById("color-color").checked : false;
      const isDuplex = duplexCheckbox ? duplexCheckbox.checked : false;

      let rate = paper === "A4" 
        ? (isColor ? (isDuplex ? rates.A4.colorDuplex : rates.A4.color) : (isDuplex ? rates.A4.bwDuplex : rates.A4.bw))
        : (isColor ? (isDuplex ? rates.A3.colorDuplex : rates.A3.color) : (isDuplex ? rates.A3.bwDuplex : rates.A3.bw));

      const totalCost = pages * copies * rate;
      if (totalEl) totalEl.textContent = `Rs.${totalCost.toFixed(2)}`;
      if (breakdownEl) breakdownEl.textContent = `${pages} pages × ${copies} copy/copies (${paper}, ${isColor ? 'Color' : 'B&W'}, ${isDuplex ? 'Duplex' : 'Single-sided'})`;
      return totalCost;
    }

    if (fileInput) {
      fileInput.addEventListener("change", (e) => {
        if (e.target.files.length > 0) {
          if (fileNameEl) fileNameEl.textContent = e.target.files[0].name;
          if (pagesInput) pagesInput.value = Math.floor(Math.random() * 20) + 5;
          calculateTotal();
        }
      });
    }

    [pagesInput, copiesInput, paperSelect, duplexCheckbox].forEach(el => {
      if (el) {
        el.addEventListener("input", calculateTotal);
        el.addEventListener("change", calculateTotal);
      }
    });

    document.querySelectorAll('input[name="color"], input[name="orientation"]').forEach(el => {
      el.addEventListener("change", calculateTotal);
    });

    calculateTotal();

    // Handle order submission & save to localStorage
    orderForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const fileName = fileInput && fileInput.files.length > 0 ? fileInput.files[0].name : "Document-print.pdf";
      const pages = pagesInput.value;
      const copies = copiesInput.value;
      const paper = paperSelect.value;
      const isColor = (document.getElementById("color-color") && document.getElementById("color-color").checked) ? "Color" : "Black and white";
      const isDuplex = duplexCheckbox && duplexCheckbox.checked ? "double-sided" : "single-sided";
      const totalCost = calculateTotal().toFixed(2);
      
      const randomToken = `PA-000${Math.floor(Math.random() * 50) + 40}`;

      const newOrder = {
        token: randomToken,
        file: fileName,
        meta: `${pages} pages, ${paper}, ${isColor}, ${isDuplex}, ${copies} copy/copies`,
        total: totalCost,
        status: "Pending",
        statusClass: "pill-pending",
        tracker: ["current", "", ""],
        note: "Just submitted. Awaiting queue assignment."
      };

      let existingOrders = JSON.parse(localStorage.getItem("printAstraOrders")) || [];
      existingOrders.unshift(newOrder);
      localStorage.setItem("printAstraOrders", JSON.stringify(existingOrders));

      window.location.href = "order.html?success=true";
    });
  }

  // --- Render orders on Student Dashboard ---
  const orderListContainer = document.getElementById("dynamic-order-list");
  if (orderListContainer) {
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get("success") === "true") {
      const banner = document.getElementById("placed-banner");
      if (banner) banner.hidden = false;
    }

    window.allStudentOrders = JSON.parse(localStorage.getItem("printAstraOrders")) || [
      {
        token: "PA-00042",
        file: "Notes-week-5.pdf",
        meta: "30 pages, A4, black and white, double-sided, 1 copy",
        total: "45.00",
        status: "Pending",
        statusClass: "pill-pending",
        tracker: ["current", "", ""],
        note: "3 jobs ahead of you. Estimated wait: about 12 minutes."
      },
      {
        token: "PA-00027",
        file: "Lab-report.pdf",
        meta: "12 pages, A4, color, 1 copy",
        total: "96.00",
        status: "Ready for pickup",
        statusClass: "pill-ready",
        tracker: ["done", "done", "current"],
        isReady: true,
        note: "Your pages are waiting at the counter. Show token PA-00027 when you collect them."
      }
    ];

    window.renderOrdersList = function(filterType = 'ALL') {
      let filteredOrders = window.allStudentOrders;

      if (filterType === 'PENDING') {
        filteredOrders = window.allStudentOrders.filter(ord => ord.status.toLowerCase() === 'pending' || ord.status.toLowerCase() === 'printing');
      } else if (filterType === 'Ready for pickup' || filterType === 'READY') {
        filteredOrders = window.allStudentOrders.filter(ord => ord.status.toLowerCase() === 'ready for pickup' || ord.status.toLowerCase() === 'completed' || ord.status.toLowerCase() === 'ready');
      }

      if (filteredOrders.length === 0) {
        orderListContainer.innerHTML = `<li class="card" style="text-align: center; color: var(--muted); padding: 24px;">No orders found for this filter.</li>`;
        return;
      }

      orderListContainer.innerHTML = filteredOrders.map(ord => `
        <li class="order">
          <div class="order-top">
            <h2 class="order-token">${ord.token}</h2>
            <span class="pill ${ord.statusClass || 'pill-pending'}">${ord.status}</span>
          </div>
          <p class="order-meta"><strong>${ord.file}</strong>, ${ord.meta}. Total <strong>Rs.${ord.total}</strong>, pay at pickup.</p>
          <ol class="tracker ${ord.isReady ? 'is-ready' : ''}" aria-label="Order progress">
            <li class="${ord.tracker ? ord.tracker[0] : 'current'}">Pending</li>
            <li class="${ord.tracker ? ord.tracker[1] : ''}">Printing</li>
            <li class="${ord.tracker ? ord.tracker[2] : ''}">Ready for pickup</li>
          </ol>
          <p class="order-note">${ord.note}</p>
        </li>
      `).join("");
    }

    window.renderOrdersList('ALL');
  }

  // --- Admin Dashboard Welcome Name & Analytics ---
  const adminWelcomeEl = document.getElementById('admin-welcome-text');
  if (adminWelcomeEl) {
    const adminName = localStorage.getItem('adminName') || localStorage.getItem('userName') || 'Admin';
    adminWelcomeEl.textContent = `Welcome back, ${adminName}! Monitor live print queues, update job statuses, and track revenue analytics.`;
  }

  const adminQueueBody = document.getElementById("admin-queue-body");
  if (adminQueueBody) {
    let orders = JSON.parse(localStorage.getItem("printAstraOrders")) || [];
    
    let totalRevenue = 0;
    let totalPages = 0;
    let totalOrders = orders.length;
    let activeQueueCount = 0;

    orders.forEach(order => {
      if (order.status === 'Ready for pickup' || order.status === 'COMPLETED' || order.status === 'Ready') {
        totalRevenue += Number(order.total || 0);
      }
      totalPages += 15;
      if (order.status === 'Pending' || order.status === 'Printing') {
        activeQueueCount++;
      }
    });

    const revEl = document.getElementById('stat-revenue');
    const pagesEl = document.getElementById('stat-pages');
    const ordersEl = document.getElementById('stat-orders');
    const queueEl = document.getElementById('stat-queue');

    if (revEl) revEl.textContent = `Rs.${totalRevenue.toFixed(2)}`;
    if (pagesEl) pagesEl.textContent = totalPages;
    if (ordersEl) ordersEl.textContent = totalOrders;
    if (queueEl) queueEl.textContent = activeQueueCount;

    if (orders.length === 0) {
      adminQueueBody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--muted); padding: 24px;">No active orders in the queue.</td></tr>`;
    } else {
      adminQueueBody.innerHTML = orders.map((ord, index) => `
        <tr>
          <td class="pos">${ord.token}</td>
          <td>Student</td>
          <td><strong>${ord.file}</strong><br><small class="muted">${ord.meta}</small></td>
          <td>1 copy</td>
          <td>Rs.${ord.total}</td>
          <td><span class="pill ${ord.statusClass}">${ord.status}</span></td>
          <td>
            <div style="display: flex; gap: 6px; align-items: center;">
              <select class="status-select" id="status-select-${index}">
                <option value="Pending" ${ord.status === 'Pending' ? 'selected' : ''}>Pending</option>
                <option value="Printing" ${ord.status === 'Printing' ? 'selected' : ''}>Printing</option>
                <option value="Ready for pickup" ${ord.status === 'Ready for pickup' || ord.status === 'Ready' ? 'selected' : ''}>Ready for pickup</option>
                <option value="COMPLETED" ${ord.status === 'COMPLETED' ? 'selected' : ''}>Completed</option>
              </select>
              <button class="btn btn-sm btn-marigold" onclick="updateOrderStatus(${index})">Update</button>
            </div>
          </td>
        </tr>
      `).join("");
    }
  }

}); // <-- Yeh DOMContentLoaded event ko yahan safely close kar raha hai

// --- Global Helper Functions ---
window.filterOrders = function(type) {
  if (typeof window.renderOrdersList === 'function') {
    window.renderOrdersList(type);
  }
};

window.updateOrderStatus = function(index) {
  let orders = JSON.parse(localStorage.getItem("printAstraOrders")) || [];
  const selectEl = document.getElementById(`status-select-${index}`);
  
  if (selectEl && orders[index]) {
    const newStatus = selectEl.value;
    orders[index].status = newStatus;

    if (newStatus === 'Pending') {
      orders[index].statusClass = 'pill-pending';
      orders[index].tracker = ["current", "", ""];
      orders[index].isReady = false;
      orders[index].note = "Order is pending in the queue.";
    } else if (newStatus === 'Printing') {
      orders[index].statusClass = 'pill-printing';
      orders[index].tracker = ["done", "current", ""];
      orders[index].isReady = false;
      orders[index].note = "Your document is currently being printed.";
    } else if (newStatus === 'Ready for pickup') {
      orders[index].statusClass = 'pill-ready';
      orders[index].tracker = ["done", "done", "current"];
      orders[index].isReady = true;
      orders[index].note = `Your pages are waiting at the counter. Show token ${orders[index].token} when you collect them.`;
    } else if (newStatus === 'COMPLETED') {
      orders[index].statusClass = 'pill-done';
      orders[index].tracker = ["done", "done", "done"];
      orders[index].isReady = true;
      orders[index].note = "Order has been successfully collected and completed.";
    }

    localStorage.setItem("printAstraOrders", JSON.stringify(orders));
    alert(`Order ${orders[index].token} status updated to: ${newStatus}`);
    location.reload();
  }
};