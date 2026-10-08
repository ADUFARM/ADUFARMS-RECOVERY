document.addEventListener("DOMContentLoaded", function () {
	const csrfMeta = document.querySelector('meta[name="csrf-token"]');
	if (csrfMeta) document.querySelectorAll("form[method='post'], form[method='POST']").forEach(function (form) {
		if (!form.querySelector('input[name="csrf_token"]')) {
			const csrfField = document.createElement("input");
			csrfField.type = "hidden";
			csrfField.name = "csrf_token";
			csrfField.value = csrfMeta.content;
			form.appendChild(csrfField);
		}
	});
	const passwordToggle = document.getElementById("passwordToggle");
	const passwordInput = document.getElementById("password");
	if (passwordToggle && passwordInput) passwordToggle.addEventListener("click", function () {
		const visible = passwordInput.type === "text";
		passwordInput.type = visible ? "password" : "text";
		passwordToggle.setAttribute("aria-pressed", String(!visible));
		passwordToggle.setAttribute("aria-label", visible ? "Show password" : "Hide password");
		const icon = passwordToggle.querySelector("i");
		if (icon) icon.className = visible ? "bi bi-eye" : "bi bi-eye-slash";
	});
	const loginForm = document.getElementById("loginForm");
	const loginSubmit = document.getElementById("loginSubmit");
	if (loginForm && loginSubmit) loginForm.addEventListener("submit", function () {
		if (loginSubmit.disabled) return;
		loginSubmit.disabled = true;
		loginSubmit.classList.add("is-loading");
	});
	const paymentCustomer = document.getElementById("paymentCustomer");
	const paymentSale = document.getElementById("paymentSale");
	if (paymentCustomer && paymentSale) {
		const paymentParams = new URLSearchParams(window.location.search);
		const requestedCustomer = paymentParams.get("customer_id") || "";
		const requestedSale = paymentParams.get("sales_id") || paymentParams.get("transaction_id") || "";
		const filterPaymentSales = function (preserveRequested) {
			const customer = String(paymentCustomer.value || "");
			let firstMatch = "";
			Array.from(paymentSale.options).forEach(function (option) {
				if (!option.value) return;
				const matches = String(option.dataset.customer || "") === customer;
				option.hidden = !matches;
				option.disabled = !matches;
				if (matches && !firstMatch) firstMatch = option.value;
			});
			paymentSale.disabled = !customer || !firstMatch;
			if (paymentSale.options[0]) paymentSale.options[0].textContent = customer
				? (firstMatch ? "Select outstanding sale" : "No outstanding sales for this customer")
				: "Select customer first";
			if (preserveRequested && requestedSale && firstMatch === requestedSale) paymentSale.value = requestedSale;
			else if (!preserveRequested) paymentSale.value = firstMatch || "";
		};
		paymentCustomer.addEventListener("change", function () { filterPaymentSales(false); });
		if (requestedCustomer) paymentCustomer.value = requestedCustomer;
		filterPaymentSales(Boolean(requestedCustomer));
	}
	const body = document.body;
	const sidebar = document.getElementById("appSidebar");
	const sidebarCollapse = document.getElementById("sidebarCollapse");
	const sidebarScrim = document.getElementById("sidebarScrim");
	const savedSidebar = localStorage.getItem("sidebarCollapsed") || localStorage.getItem("adufarms-sidebar");
	if (savedSidebar === "true" || savedSidebar === "collapsed") {
		if (window.matchMedia("(min-width: 901px)").matches) body.classList.add("sidebar-collapsed");
	}
	if (sidebarCollapse) sidebarCollapse.addEventListener("click", function () {
		if (window.matchMedia("(max-width: 900px)").matches) { body.classList.toggle("sidebar-open"); return; }
		body.classList.toggle("sidebar-collapsed");
		const collapsed = body.classList.contains("sidebar-collapsed");
		localStorage.setItem("sidebarCollapsed", String(collapsed));
		localStorage.setItem("adufarms-sidebar", collapsed ? "collapsed" : "expanded");
		const icon = sidebarCollapse.querySelector("i");
		if (icon) icon.className = body.classList.contains("sidebar-collapsed") ? "bi bi-layout-sidebar" : "bi bi-layout-sidebar-inset";
	});
	const railExpand = document.getElementById("railExpand");
	if (railExpand) railExpand.addEventListener("click", function () {
		body.classList.remove("sidebar-collapsed");
		try { localStorage.setItem("sidebarCollapsed", "false"); localStorage.setItem("adufarms-sidebar", "expanded"); } catch (e) {}
	});
	document.querySelectorAll(".sidebar-group-toggle").forEach(function (toggle) {
		toggle.addEventListener("click", function () {
			const list = document.getElementById(toggle.getAttribute("aria-controls"));
			const open = toggle.getAttribute("aria-expanded") !== "true";
			document.querySelectorAll(".sidebar-group-toggle").forEach(function (other) {
				if (other === toggle) return;
				other.setAttribute("aria-expanded", "false");
				const otherList = document.getElementById(other.getAttribute("aria-controls"));
				if (otherList) otherList.hidden = true;
			});
			toggle.setAttribute("aria-expanded", open ? "true" : "false");
			if (list) list.hidden = !open;
			try {
				const openGroups = [];
				document.querySelectorAll(".sidebar-group-toggle[aria-expanded='true']").forEach(function (t) {
					const grp = t.closest(".sidebar-group");
					if (grp && grp.dataset.group) openGroups.push(grp.dataset.group);
				});
				localStorage.setItem("adufarms-nav-groups", JSON.stringify(openGroups));
			} catch (e) {}
		});
	});
	try {
		const savedGroups = JSON.parse(localStorage.getItem("adufarms-nav-groups") || "[]");
		if (Array.isArray(savedGroups) && savedGroups.length) {
			document.querySelectorAll(".sidebar-group").forEach(function (grp) {
				if (savedGroups.indexOf(grp.dataset.group) === -1) return;
				const toggle = grp.querySelector(".sidebar-group-toggle");
				const list = grp.querySelector(".sidebar-group-list");
				if (toggle && list && toggle.getAttribute("aria-expanded") !== "true") {
					toggle.setAttribute("aria-expanded", "true");
					list.hidden = false;
				}
			});
		}
	} catch (e) {}
	let railTip = null, railTipTimer = null;
	function hideRailTip() {
		if (railTipTimer) { window.clearTimeout(railTipTimer); railTipTimer = null; }
		if (railTip && railTip.parentNode) railTip.parentNode.removeChild(railTip);
		railTip = null;
	}
	document.querySelectorAll(".app-sidebar [data-tip]").forEach(function (el) {
		el.addEventListener("mouseenter", function () {
			if (!body.classList.contains("sidebar-collapsed")) return;
			hideRailTip();
			railTipTimer = window.setTimeout(function () {
				if (!body.classList.contains("sidebar-collapsed")) return;
				const rect = el.getBoundingClientRect();
				railTip = document.createElement("div");
				railTip.className = "rail-tip";
				railTip.textContent = el.getAttribute("data-tip");
				railTip.style.left = Math.round(rect.right + 12) + "px";
				railTip.style.top = Math.round(rect.top + rect.height / 2) + "px";
				railTip.style.transform = "translateY(-50%) scale(.96)";
				document.body.appendChild(railTip);
				requestAnimationFrame(function () {
					if (!railTip) return;
					railTip.style.transform = "translateY(-50%) scale(1)";
					railTip.classList.add("show");
				});
			}, 250);
		});
		el.addEventListener("mouseleave", hideRailTip);
		el.addEventListener("focus", function () {
			if (!body.classList.contains("sidebar-collapsed")) return;
			hideRailTip();
			const rect = el.getBoundingClientRect();
			railTip = document.createElement("div");
			railTip.className = "rail-tip show";
			railTip.textContent = el.getAttribute("data-tip");
			railTip.style.left = Math.round(rect.right + 12) + "px";
			railTip.style.top = Math.round(rect.top + rect.height / 2) + "px";
			railTip.style.transform = "translateY(-50%)";
		});
		el.addEventListener("blur", hideRailTip);
	});
	if (sidebar) sidebar.addEventListener("scroll", hideRailTip, { passive: true });
	const savedTheme = localStorage.getItem("adufarms-theme");
	if (savedTheme) body.dataset.theme = savedTheme;
	const themeToggle = document.getElementById("themeToggle");
	if (themeToggle) themeToggle.addEventListener("click", function () {
		const nextTheme = body.dataset.theme === "dark" ? "light" : "dark";
		body.dataset.theme = nextTheme;
		localStorage.setItem("adufarms-theme", nextTheme);
		const icon = themeToggle.querySelector("i");
		if (icon) icon.className = nextTheme === "dark" ? "bi bi-sun" : "bi bi-moon-stars";
	});
	const menuToggle = document.getElementById("mobileMenuToggle");
	if (menuToggle) menuToggle.addEventListener("click", function () {
		if (window.matchMedia("(max-width: 900px)").matches) { body.classList.toggle("sidebar-open"); return; }
		body.classList.remove("sidebar-collapsed");
		try { localStorage.setItem("sidebarCollapsed", "false"); localStorage.setItem("adufarms-sidebar", "expanded"); } catch (e) {}
	});
	if (sidebarScrim) sidebarScrim.addEventListener("click", function () { body.classList.remove("sidebar-open"); });
	if (sidebar) sidebar.querySelectorAll(".sidebar-nav a").forEach(function (link) {
		if (!link.getAttribute("aria-label")) {
			const label = link.querySelector("span:not(.nav-icon)");
			if (label) link.setAttribute("aria-label", label.textContent.trim());
		}
	});
	document.querySelectorAll(".app-sidebar a").forEach(function (link) { link.addEventListener("click", function () { body.classList.remove("sidebar-open"); }); });
	const popoverPairs = [["notificationToggle", "notificationPanel"], ["profileToggle", "profilePanel"], ["newTransactionToggle", "newTransactionPanel"]];
	const closePopovers = function () {
		document.querySelectorAll(".popover-panel.open, .sidebar-popover.open").forEach(function (panel) {
			panel.classList.remove("open");
			const toggle = document.querySelector('[aria-controls="' + panel.id + '"]');
			if (toggle) toggle.setAttribute("aria-expanded", "false");
		});
	};
	popoverPairs.forEach(function (pair) {
		const toggle = document.getElementById(pair[0]);
		const panel = document.getElementById(pair[1]);
		if (!toggle || !panel) return;
		toggle.addEventListener("click", function (event) {
			event.stopPropagation();
			const wasOpen = panel.classList.contains("open");
			closePopovers();
			if (!wasOpen) {
				panel.classList.add("open");
				toggle.setAttribute("aria-expanded", "true");
			} else {
				toggle.setAttribute("aria-expanded", "false");
			}
		});
		panel.addEventListener("click", function (event) { event.stopPropagation(); });
	});
	document.addEventListener("click", closePopovers);
	document.addEventListener("keydown", function (event) { if (event.key === "Escape") { body.classList.remove("sidebar-open"); closePopovers(); } });

	const modalElement = document.getElementById("actionConfirmModal");
	if (modalElement && typeof bootstrap !== "undefined") {
		const modal = new bootstrap.Modal(modalElement);
		const message = document.getElementById("actionConfirmMessage");
		const notice = modalElement.querySelector(".modal-body .alert");
		const confirmButton = document.getElementById("actionConfirmButton");
		const title = modalElement.querySelector(".modal-title");
		const reasonLabel = modalElement.querySelector("label[for='reversalReason']");
		const reversalReason = document.getElementById("reversalReason");
		let pendingForm = null;
		document.querySelectorAll("form[onsubmit]").forEach(function (form) {
			const inlineHandler = form.getAttribute("onsubmit") || "";
			if (inlineHandler.includes("confirm")) {
				form.removeAttribute("onsubmit");
				form.dataset.confirm = form.action.includes("/restore") ? "Restore this transaction?" : "Are you sure you want to reverse this transaction?";
			}
		});
		document.querySelectorAll("form[data-confirm]").forEach(function (form) {
			form.addEventListener("submit", function (event) {
				if (form.dataset.confirmed === "true") { form.dataset.confirmed = "false"; return; }
				event.preventDefault();
				pendingForm = form;
				const isRestore = form.action.includes("/restore");
				if (title) title.textContent = isRestore ? "Confirm Transaction Restoration" : "Confirm Transaction Reversal";
				if (notice) notice.innerHTML = '<i class="bi bi-exclamation-triangle-fill me-2" aria-hidden="true"></i>' + (isRestore ? "This restoration is recorded in the audit log and returns the transaction to active records." : "This reversal is recorded in the audit log and does not permanently delete the transaction.");
				if (message) { message.textContent = ""; message.classList.add("d-none"); }
				if (reasonLabel) reasonLabel.innerHTML = (isRestore ? "Business reason for restoration" : "Business reason for reversal") + ' <span class="required-mark">*</span>';
				if (confirmButton) { confirmButton.textContent = isRestore ? "Restore Transaction" : "Reverse Transaction"; confirmButton.className = "btn " + (isRestore ? "btn-success" : "btn-warning"); }
				if (reversalReason) { reversalReason.value = ""; reversalReason.placeholder = isRestore ? "Example: Reversal was made in error" : "Example: Duplicate or incorrect transaction"; reversalReason.classList.remove("is-invalid"); }
				modal.show();
			});
		});
		if (confirmButton) confirmButton.addEventListener("click", function () {
			if (!pendingForm) return;
			const reason = reversalReason ? reversalReason.value.trim() : "";
			if (!reason) { if (reversalReason) { reversalReason.classList.add("is-invalid"); reversalReason.focus(); } return; }
			let field = pendingForm.querySelector('input[name="reason"]');
			if (!field) { field = document.createElement("input"); field.type = "hidden"; field.name = "reason"; pendingForm.appendChild(field); }
			field.value = reason; pendingForm.dataset.confirmed = "true"; modal.hide(); pendingForm.requestSubmit(); pendingForm = null;
		});
	}
	const deleteModalElement = document.getElementById("deleteTransactionModal");
	const deleteForm = document.getElementById("deleteTransactionForm");
	if (deleteModalElement && deleteForm) {
		deleteModalElement.addEventListener("show.bs.modal", function (event) {
			const trigger = event.relatedTarget;
			if (!trigger) return;
			deleteForm.action = trigger.dataset.deleteUrl;
			const type = trigger.dataset.deleteType || "Transaction";
			const rowCells = trigger.closest("tr") ? trigger.closest("tr").children : [];
			const cellText = function (index) { return rowCells[index] ? rowCells[index].textContent.trim() : "-"; };
			const title = document.getElementById("deleteTransactionTitle");
			const messageText = document.getElementById("deleteTransactionMessage");
			const submitText = document.getElementById("deleteTransactionSubmit");
			if (title) title.textContent = "Permanently Delete " + type;
			if (messageText) messageText.textContent = "This permanently deletes the selected " + type.toLowerCase() + " and cannot be undone. Your reason will be retained in the audit log.";
			if (submitText) submitText.textContent = "Permanently Delete " + type;
			const fields = { Id: "deleteId", Type: "deleteType", Party: "deleteParty", Quantity: "deleteQuantity", Amount: "deleteAmount", Date: "deleteDate" };
			Object.keys(fields).forEach(function (field) {
				const target = document.getElementById("deleteTransaction" + field);
				if (target) target.textContent = trigger.dataset[fields[field]] || "-";
			});
			const paid = document.getElementById("deleteTransactionPaid");
			const balance = document.getElementById("deleteTransactionBalance");
			const method = document.getElementById("deleteTransactionMethod");
			if (type === "Sale") {
				if (paid) paid.textContent = cellText(6);
				if (balance) balance.textContent = cellText(7);
				if (method) method.textContent = "-";
			} else if (type === "Payment") {
				if (paid) paid.textContent = "-";
				if (balance) balance.textContent = "-";
				if (method) method.textContent = cellText(4);
			} else {
				if (paid) paid.textContent = "-";
				if (balance) balance.textContent = "-";
				if (method) method.textContent = "-";
			}
			const reason = document.getElementById("deleteReason");
			if (reason) { reason.value = ""; reason.classList.remove("is-invalid"); }
		});
		deleteForm.addEventListener("submit", function (event) {
			const reason = document.getElementById("deleteReason");
			if (!reason || !reason.value.trim()) { event.preventDefault(); reason.classList.add("is-invalid"); reason.focus(); }
		});
	}
	document.querySelectorAll("form").forEach(function (form) {
		form.addEventListener("submit", function () {
			if (form.id === "loginForm") return;
			const button = form.querySelector("button[type='submit'], button:not([type])");
			if (!button || form.dataset.confirmed === "true") return;
			button.disabled = true;
			button.dataset.originalText = button.innerHTML;
			button.innerHTML = '<span class="spinner-border spinner-border-sm me-1" aria-hidden="true"></span> Processing...';
		});
	});
	document.querySelectorAll(".app-alerts .alert").forEach(function (alert) {
		let remaining = 5000, start = Date.now(), timer = null;
		function closeAlert() { if (typeof bootstrap !== "undefined") bootstrap.Alert.getOrCreateInstance(alert).close(); }
		function schedule(delay) { timer = window.setTimeout(closeAlert, delay); }
		schedule(remaining);
		alert.addEventListener("mouseenter", function () { if (timer) { window.clearTimeout(timer); timer = null; remaining -= Date.now() - start; } });
		alert.addEventListener("mouseleave", function () { if (!timer) { start = Date.now(); schedule(Math.max(remaining, 1500)); } });
		alert.addEventListener("focusin", function () { if (timer) { window.clearTimeout(timer); timer = null; remaining -= Date.now() - start; } });
		alert.addEventListener("focusout", function () { if (!timer) { start = Date.now(); schedule(Math.max(remaining, 1500)); } });
	});
	document.querySelectorAll("[data-table-search]").forEach(function (input) {
		input.addEventListener("input", function () {
			const table = document.querySelector(input.dataset.tableSearch);
			if (!table) return;
			const query = input.value.toLowerCase();
			table.querySelectorAll("tbody tr").forEach(function (row) {
				row.hidden = query && !row.textContent.toLowerCase().includes(query);
			});
			const card = table.closest(".card");
			if (card) paginateCard(card);
		});
	});
	document.querySelectorAll("table.sortable thead th[data-sort]").forEach(function (th) {
		th.style.cursor = "pointer";
		th.title = "Sort";
		th.setAttribute("tabindex", "0");
		th.setAttribute("role", "columnheader");
		if (!th.hasAttribute("aria-sort")) th.setAttribute("aria-sort", "none");
		function activateSort() { th.click(); }
		th.addEventListener("click", function () {
			const table = th.closest("table");
			const idx = Array.prototype.indexOf.call(th.parentNode.children, th);
			const asc = th.dataset.dir !== "asc";
			table.querySelectorAll("thead th").forEach(function (h) { delete h.dataset.dir; h.setAttribute("aria-sort", "none"); });
			th.dataset.dir = asc ? "asc" : "desc";
			th.setAttribute("aria-sort", asc ? "ascending" : "descending");
			const rows = Array.from(table.querySelectorAll("tbody tr"));
			rows.sort(function (a, b) {
				const av = (a.children[idx] ? a.children[idx].textContent.trim() : "").toLowerCase();
				const bv = (b.children[idx] ? b.children[idx].textContent.trim() : "").toLowerCase();
				const an = parseFloat(av.replace(/[^0-9.\-]/g, ""));
				const bn = parseFloat(bv.replace(/[^0-9.\-]/g, ""));
				let cmp = 0;
				if (!isNaN(an) && !isNaN(bn) && av.match(/[0-9]/) && bv.match(/[0-9]/)) cmp = an - bn;
				else cmp = av.localeCompare(bv);
				return asc ? cmp : -cmp;
			});
			const tb = table.querySelector("tbody");
			rows.forEach(function (r) { tb.appendChild(r); });
		});
		th.addEventListener("keydown", function (e) {
			if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activateSort(); }
		});
	});
	window.paginateCard = paginateCard;
	function paginateCard(card) {
		const table = card.querySelector("table");
		if (!table) return;
		let page = parseInt(card.dataset.page || "1", 10);
		const per = 15;
		const rows = Array.from(table.querySelectorAll("tbody tr")).filter(function (r) { return !r.hidden && !r.querySelector("td[colspan]"); });
		const pages = Math.max(1, Math.ceil(rows.length / per));
		if (page > pages) page = pages;
		card.dataset.page = String(page);
		rows.forEach(function (r, i) {
			r.style.display = (i >= (page - 1) * per && i < page * per) ? "" : "none";
		});
		const info = card.querySelector("[data-page-info]");
		if (info) info.textContent = rows.length ? "Page " + page + " of " + pages + " · " + rows.length + (rows.length === 1 ? " row" : " rows") : "No records to show";
	}
	document.querySelectorAll(".card").forEach(function (card) {
		if (!card.querySelector("table") || !card.querySelector("[data-page-next]")) return;
		card.dataset.page = "1";
		paginateCard(card);
		card.querySelector("[data-page-next]").addEventListener("click", function () { card.dataset.page = String(parseInt(card.dataset.page, 10) + 1); paginateCard(card); });
		card.querySelector("[data-page-prev]").addEventListener("click", function () { card.dataset.page = String(Math.max(1, parseInt(card.dataset.page, 10) - 1)); paginateCard(card); });
	});

	// Pin the Actions column of wide ledger tables so buttons stay reachable without sideways scrolling.
	document.querySelectorAll(".table-responsive > table").forEach(function (table) {
		var firstRow = table.querySelector("tbody tr");
		var lastCell = firstRow && firstRow.lastElementChild;
		var headCell = table.querySelector("thead tr:last-child th:last-child");
		if (!lastCell || !headCell || !lastCell.querySelector(".btn, button, form")) { return; }
		table.classList.add("has-sticky-actions");
		headCell.classList.add("sticky-actions");
		table.querySelectorAll("tbody tr").forEach(function (row) {
			if (row.lastElementChild && row.children.length > 2) { row.lastElementChild.classList.add("sticky-actions"); }
		});
	});

	// Label every cell with its column header so tables can reflow into cards on phones (see .table-cards in CSS).
	document.querySelectorAll(".table-responsive > table").forEach(function (table) {
		var heads = Array.from(table.querySelectorAll("thead tr:last-child th")).map(function (th) {
			return th.textContent.replace(/[↕↑↓]/g, "").trim();
		});
		if (!heads.length) { return; }
		table.classList.add("table-cards");
		table.querySelectorAll("tbody tr").forEach(function (row) {
			Array.from(row.children).forEach(function (cell, index) {
				if (cell.hasAttribute("colspan")) { return; }
				cell.setAttribute("data-label", heads[index] || "");
				if (!heads[index] || heads[index] === "#") { cell.classList.add("card-cell-bare"); }
			});
		});
	});
});

/* =====================================================================
   PREMIUM MICRO-INTERACTIONS — loaded after main DOMContentLoaded block
   ===================================================================== */
(function () {
  /* ── Page loader bar ─────────────────────────────────────────────── */
  var loader = document.createElement('div');
  loader.id = 'p-loader';
  loader.style.cssText =
    'position:fixed;top:0;left:0;right:0;height:3px;z-index:9999;' +
    'background:linear-gradient(90deg,#145533,#f5b727,#145533);' +
    'background-size:200% 100%;transform:scaleX(0);transform-origin:left;' +
    'transition:transform .4s cubic-bezier(.22,1,.36,1);pointer-events:none;';
  document.body.appendChild(loader);

  /* Show loader on internal link clicks */
  document.addEventListener('click', function (e) {
    var a = e.target.closest('a');
    if (!a || !a.href || a.target === '_blank' || a.href.startsWith('#') ||
        a.href.startsWith('mailto:') || a.href.startsWith('javascript:') ||
        a.getAttribute('data-bs-toggle') || a.getAttribute('download')) return;
    if (new URL(a.href, location.href).origin !== location.origin) return;
    loader.style.transform = 'scaleX(.72)';
    loader.style.opacity = '1';
  });
  window.addEventListener('pageshow', function () {
    loader.style.transform = 'scaleX(1)';
    setTimeout(function () { loader.style.opacity = '0'; }, 280);
  });

  /* ── Button ripple ───────────────────────────────────────────────── */
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('.btn, .dx-btn, .login-submit');
    if (!btn || btn.disabled) return;
    var r = document.createElement('span');
    var rect = btn.getBoundingClientRect();
    var size = Math.max(rect.width, rect.height) * 2;
    r.style.cssText =
      'position:absolute;border-radius:50%;pointer-events:none;' +
      'width:' + size + 'px;height:' + size + 'px;' +
      'left:' + (e.clientX - rect.left - size / 2) + 'px;' +
      'top:' + (e.clientY - rect.top - size / 2) + 'px;' +
      'background:rgba(255,255,255,.28);transform:scale(0);' +
      'animation:p-ripple .55s cubic-bezier(.22,1,.36,1) forwards;';
    if (!document.getElementById('p-ripple-style')) {
      var s = document.createElement('style');
      s.id = 'p-ripple-style';
      s.textContent = '@keyframes p-ripple{to{transform:scale(1);opacity:0}}';
      document.head.appendChild(s);
    }
    var pos = getComputedStyle(btn).position;
    if (pos === 'static') btn.style.position = 'relative';
    btn.style.overflow = 'hidden';
    btn.appendChild(r);
    r.addEventListener('animationend', function () { r.remove(); });
  });

  /* ── Sidebar collapsed tooltips ──────────────────────────────────── */
  var tip = null;
  document.addEventListener('mouseover', function (e) {
    if (!document.body.classList.contains('sidebar-collapsed')) return;
    var el = e.target.closest('[data-tip]');
    if (!el) return;
    if (tip) tip.remove();
    tip = document.createElement('div');
    tip.className = 'p-sidebar-tip';
    tip.textContent = el.getAttribute('data-tip');
    tip.style.cssText =
      'position:fixed;left:80px;padding:6px 12px;border-radius:10px;' +
      'background:#0d3d27;color:#fff;font-size:.78rem;font-weight:700;' +
      'white-space:nowrap;z-index:2000;pointer-events:none;' +
      'box-shadow:0 6px 18px rgba(4,20,12,.38);' +
      'animation:p-pop .14s cubic-bezier(.22,1,.36,1) both;';
    var rect = el.getBoundingClientRect();
    tip.style.top = (rect.top + rect.height / 2 - 16) + 'px';
    document.body.appendChild(tip);
  });
  document.addEventListener('mouseout', function (e) {
    var el = e.target.closest('[data-tip]');
    if (el && tip) { tip.remove(); tip = null; }
  });

  /* ── Stat cards: animated count-up ──────────────────────────────── */
  if (!window.matchMedia('(prefers-reduced-motion:reduce)').matches) {
    var countEls = document.querySelectorAll('.stat-card .stat-value, .dx-stock-figure');
    countEls.forEach(function (el) {
      var text = el.textContent.trim();
      var m = text.match(/-?[\d,]+(?:\.\d+)?/);
      if (!m) return;
      var target = parseFloat(m[0].replace(/,/g, ''));
      var dec = (m[0].split('.')[1] || '').length;
      var pre = text.slice(0, m.index), post = text.slice(m.index + m[0].length);
      if (!isFinite(target) || target === 0) return;
      var t0 = performance.now(), dur = 800;
      (function tick(now) {
        var k = Math.min(1, (now - t0) / dur);
        var e2 = 1 - Math.pow(1 - k, 3);
        el.textContent = pre + (target * e2).toLocaleString(undefined, {
          minimumFractionDigits: dec, maximumFractionDigits: dec
        }) + post;
        if (k < 1) requestAnimationFrame(tick); else el.textContent = text;
      })(t0);
    });
  }

  /* ── Card hover: subtle parallax tilt ───────────────────────────── */
  if (window.matchMedia('(hover:hover) and (pointer:fine)').matches &&
      !window.matchMedia('(prefers-reduced-motion:reduce)').matches) {
    document.querySelectorAll('.dx-kpi, .stat-card').forEach(function (card) {
      card.addEventListener('mousemove', function (e) {
        var r = card.getBoundingClientRect();
        var x = (e.clientX - r.left) / r.width - 0.5;
        var y = (e.clientY - r.top) / r.height - 0.5;
        card.style.transform = 'translateY(-4px) rotateX(' + (-y * 6) + 'deg) rotateY(' + (x * 6) + 'deg)';
        card.style.transition = 'transform .08s ease';
      });
      card.addEventListener('mouseleave', function () {
        card.style.transform = '';
        card.style.transition = 'transform .36s cubic-bezier(.22,1,.36,1)';
      });
    });
  }

  /* ── Flash message auto-dismiss ─────────────────────────────────── */
  setTimeout(function () {
    document.querySelectorAll('.app-alerts .alert').forEach(function (el) {
      el.style.transition = 'opacity .5s ease, transform .5s ease, max-height .5s ease';
      el.style.opacity = '0';
      el.style.transform = 'translateY(-8px)';
      setTimeout(function () { el.style.maxHeight = '0'; el.style.margin = '0'; }, 450);
      setTimeout(function () { el.remove(); }, 1000);
    });
  }, 5500);

  /* ── Table row: click-to-navigate shortcut ───────────────────────── */
  document.querySelectorAll('.table tbody tr[data-href]').forEach(function (row) {
    row.style.cursor = 'pointer';
    row.addEventListener('click', function (e) {
      if (e.target.closest('a, button, input, select, textarea, [data-bs-toggle]')) return;
      window.location.href = row.dataset.href;
    });
  });

  // Pop-ups (Bootstrap modals) must sit directly under <body>. Written inside a page card that lifts on hover (CSS transform),
  // the browser positions a "fixed" pop-up relative to that card instead of the screen, which pushed its buttons off-screen.
  document.querySelectorAll('.modal').forEach(function (modal) {
    if (modal.parentElement !== document.body) document.body.appendChild(modal);
  });

  // Inactivity timeout: sign out an unattended screen. Activity in ANY open tab counts (shared through localStorage).
  (function () {
    const meta = document.querySelector('meta[name="session-timeout"]');
    if (!meta) return;                                   // not signed in
    const limit = parseInt(meta.content, 10) * 1000, warnAt = Math.min(60000, limit / 2), KEY = 'adufarms-last-activity';
    const token = (document.querySelector('meta[name="csrf-token"]') || {}).content || '';
    let last = Date.now(), lastPing = Date.now(), banner = null;
    const store = (v) => { try { localStorage.setItem(KEY, String(v)); } catch (e) {} };
    const shared = () => { try { return parseInt(localStorage.getItem(KEY) || '0', 10); } catch (e) { return 0; } };
    const touch = () => { last = Date.now(); if (last - shared() > 2000) store(last); if (banner) hideBanner(); };
    ['mousemove', 'mousedown', 'keydown', 'wheel', 'scroll', 'touchstart', 'click'].forEach((name) =>
      window.addEventListener(name, touch, { passive: true, capture: true }));
    store(last);

    const signOut = () => { window.location.replace('/logout?reason=idle'); };
    const ping = () => {
      lastPing = Date.now();
      const body = new URLSearchParams({ csrf_token: token });
      fetch('/session/ping', { method: 'POST', body, credentials: 'same-origin', redirect: 'manual' })
        .then((r) => { if (r.status !== 204) signOut(); }).catch(() => {});
    };
    function showBanner(secondsLeft) {
      if (!banner) {
        banner = document.createElement('div');
        banner.className = 'idle-warning';
        banner.setAttribute('role', 'alert');
        banner.innerHTML = '<i class="bi bi-hourglass-split"></i><span></span><button type="button">Stay signed in</button>';
        banner.querySelector('button').addEventListener('click', () => { touch(); ping(); });
        document.body.appendChild(banner);
      }
      banner.querySelector('span').textContent = 'You will be signed out in ' + secondsLeft + ' seconds because of inactivity.';
    }
    function hideBanner() { if (banner) { banner.remove(); banner = null; } }
    function check() {
      const idle = Date.now() - Math.max(last, shared());
      if (idle >= limit) return signOut();
      if (idle >= limit - warnAt) showBanner(Math.max(1, Math.ceil((limit - idle) / 1000)));
      else if (banner) hideBanner();
      // While the person is actively working, keep the server session alive (well inside the limit).
      if (idle < limit / 3 && Date.now() - lastPing > Math.min(240000, limit / 3)) ping();
    }
    setInterval(check, 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });   // laptop woke from sleep
    window.addEventListener('focus', check);
  })();

  // Press "/" anywhere (outside a form field) to jump to the global search.
  document.addEventListener('keydown', function (e) {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const search = document.querySelector('.global-search input');
    if (search) { e.preventDefault(); search.focus(); search.select(); }
  });

})();

