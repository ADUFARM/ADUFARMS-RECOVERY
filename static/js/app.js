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
		// The server pre-selects the customer when only the sale is given (e.g. "Record payment" on a statement).
		const requestedCustomer = paymentParams.get("customer_id") || paymentCustomer.value || "";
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
	const store = {
		get: function (key) { try { return localStorage.getItem(key); } catch (e) { return null; } },
		set: function (key, value) { try { localStorage.setItem(key, value); } catch (e) {} }
	};

	/* ── Sidebar: desktop rail collapse, tablet/phone drawer ─────────────── */
	const sidebar = document.getElementById("appSidebar");
	const sidebarCollapse = document.getElementById("sidebarCollapse");
	const sidebarClose = document.getElementById("sidebarClose");
	const sidebarScrim = document.getElementById("sidebarScrim");
	const menuToggle = document.getElementById("mobileMenuToggle");
	const drawerQuery = window.matchMedia("(max-width: 991.98px)");
	const isDrawer = function () { return drawerQuery.matches; };

	function syncCollapseButton() {
		if (!sidebarCollapse) return;
		const collapsed = body.classList.contains("sidebar-collapsed");
		sidebarCollapse.setAttribute("aria-pressed", String(collapsed));
		sidebarCollapse.setAttribute("aria-label", collapsed ? "Expand sidebar" : "Collapse sidebar");
	}
	function setDrawer(open, restoreFocus) {
		body.classList.toggle("sidebar-open", open);
		if (menuToggle) menuToggle.setAttribute("aria-expanded", String(open));
		if (sidebarScrim) sidebarScrim.hidden = !open;
		if (sidebar) {
			// A closed off-canvas drawer must not be reachable with the keyboard or a screen reader.
			if (isDrawer() && !open) sidebar.setAttribute("inert", ""); else sidebar.removeAttribute("inert");
		}
		if (open && sidebar) {
			const target = sidebar.querySelector(".sb-link.is-active") || sidebar.querySelector(".sb-link");
			if (target) target.focus();
		} else if (restoreFocus && menuToggle) {
			menuToggle.focus();
		}
	}
	function onViewportChange() {
		if (!isDrawer()) body.classList.remove("sidebar-open");
		setDrawer(false, false);
		syncCollapseButton();
	}
	if (drawerQuery.addEventListener) drawerQuery.addEventListener("change", onViewportChange);
	onViewportChange();

	if (sidebarCollapse) sidebarCollapse.addEventListener("click", function () {
		body.classList.toggle("sidebar-collapsed");
		store.set("sidebarCollapsed", String(body.classList.contains("sidebar-collapsed")));
		hideRailTip();
		syncCollapseButton();
	});
	if (menuToggle) menuToggle.addEventListener("click", function () { setDrawer(!body.classList.contains("sidebar-open"), false); });
	if (sidebarClose) sidebarClose.addEventListener("click", function () { setDrawer(false, true); });
	if (sidebarScrim) sidebarScrim.addEventListener("click", function () { setDrawer(false, true); });
	if (sidebar) sidebar.addEventListener("keydown", function (event) {
		if (!isDrawer() || !body.classList.contains("sidebar-open") || event.key !== "Tab") return;
		// Keep keyboard focus inside the open drawer.
		const focusable = Array.from(sidebar.querySelectorAll("a[href], button:not([disabled])")).filter(function (el) { return el.offsetParent !== null; });
		if (!focusable.length) return;
		const first = focusable[0], last = focusable[focusable.length - 1];
		if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
		else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
	});

	// Sections expand and collapse; the choice is remembered, and the section holding the current page always opens.
	let closedSections = [];
	try { closedSections = JSON.parse(store.get("adufarms-nav-closed") || "[]"); if (!Array.isArray(closedSections)) closedSections = []; } catch (e) { closedSections = []; }
	document.querySelectorAll(".sb-section").forEach(function (section) {
		const toggle = section.querySelector(".sb-section-toggle");
		const list = section.querySelector(".sb-list");
		if (!toggle || !list) return;
		const setOpen = function (open) { toggle.setAttribute("aria-expanded", String(open)); list.hidden = !open; };
		setOpen(section.classList.contains("is-current") || closedSections.indexOf(section.dataset.section) === -1);
		toggle.addEventListener("click", function () {
			const open = toggle.getAttribute("aria-expanded") !== "true";
			setOpen(open);
			closedSections = closedSections.filter(function (key) { return key !== section.dataset.section; });
			if (!open) closedSections.push(section.dataset.section);
			store.set("adufarms-nav-closed", JSON.stringify(closedSections));
		});
	});

	// Tooltips for the icon-only rail (one system, mouse and keyboard).
	let railTip = null;
	function hideRailTip() { if (railTip) { railTip.remove(); railTip = null; } }
	function showRailTip(el) {
		if (!body.classList.contains("sidebar-collapsed") || isDrawer()) return;
		hideRailTip();
		const rect = el.getBoundingClientRect();
		railTip = document.createElement("div");
		railTip.className = "rail-tip";
		railTip.setAttribute("role", "tooltip");
		railTip.textContent = el.getAttribute("data-tip");
		railTip.style.left = Math.round(rect.right + 10) + "px";
		railTip.style.top = Math.round(rect.top + rect.height / 2) + "px";
		document.body.appendChild(railTip);
		requestAnimationFrame(function () { if (railTip) railTip.classList.add("show"); });
	}
	document.querySelectorAll(".sb [data-tip]").forEach(function (el) {
		el.addEventListener("mouseenter", function () { showRailTip(el); });
		el.addEventListener("focus", function () { showRailTip(el); });
		el.addEventListener("mouseleave", hideRailTip);
		el.addEventListener("blur", hideRailTip);
	});
	if (sidebar) sidebar.addEventListener("scroll", hideRailTip, { passive: true, capture: true });
	document.querySelectorAll(".sb a[href]").forEach(function (link) { link.addEventListener("click", function () { if (isDrawer()) setDrawer(false, false); }); });

	/* ── Appearance (light / dark) ───────────────────────────────────────── */
	const themeToggle = document.getElementById("themeToggle");
	function syncThemeButton() {
		if (!themeToggle) return;
		const dark = body.dataset.theme === "dark";
		themeToggle.setAttribute("aria-pressed", String(dark));
		themeToggle.setAttribute("aria-label", dark ? "Switch to light appearance" : "Switch to dark appearance");
		const icon = themeToggle.querySelector("i");
		if (icon) icon.className = dark ? "bi bi-sun" : "bi bi-moon-stars";
	}
	syncThemeButton();
	if (themeToggle) themeToggle.addEventListener("click", function () {
		body.dataset.theme = body.dataset.theme === "dark" ? "light" : "dark";
		store.set("adufarms-theme", body.dataset.theme);
		syncThemeButton();
	});

	/* ── Pop-over menus (notifications, account, new transaction) ───────── */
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
				const first = panel.querySelector("a[href]");
				if (first && event.detail === 0) first.focus();     // opened with the keyboard
			}
		});
		panel.addEventListener("click", function (event) { event.stopPropagation(); });
	});
	document.addEventListener("click", closePopovers);
	document.addEventListener("keydown", function (event) {
		if (event.key !== "Escape") return;
		const openPanel = document.querySelector(".popover-panel.open, .sidebar-popover.open");
		if (openPanel) {
			const toggle = document.querySelector('[aria-controls="' + openPanel.id + '"]');
			closePopovers();
			if (toggle) toggle.focus();
			return;
		}
		if (body.classList.contains("sidebar-open")) setDrawer(false, true);
	});

	/* ── Confirmations ─────────────────────────────────────────────────────
	   Reversals ask for a reason (kept in the audit log). Every other confirmation (saving an edit, restoring,
	   deleting a user, restoring a backup...) shows its own message with a matching button and no reason box. */
	const modalElement = document.getElementById("actionConfirmModal");
	if (modalElement && typeof bootstrap !== "undefined") {
		const modal = new bootstrap.Modal(modalElement);
		const title = document.getElementById("actionConfirmTitle");
		const notice = document.getElementById("actionConfirmNotice");
		const message = document.getElementById("actionConfirmMessage");
		const reasonBlock = document.getElementById("actionConfirmReasonBlock");
		const reasonLabel = document.getElementById("reversalReasonLabel");
		const reversalReason = document.getElementById("reversalReason");
		const confirmButton = document.getElementById("actionConfirmButton");
		let pendingForm = null, pendingNeedsReason = false;

		document.querySelectorAll("form[onsubmit]").forEach(function (form) {
			const handler = form.getAttribute("onsubmit") || "";
			const match = handler.match(/confirm\(\s*(["'])([\s\S]*)\1\s*\)/);
			if (!match) return;
			let text = match[2];
			if (match[1] === '"') { try { text = JSON.parse('"' + text + '"'); } catch (e) {} }
			else { text = text.replace(/\\'/g, "'"); }
			form.removeAttribute("onsubmit");
			form.dataset.confirm = text;
		});
		document.querySelectorAll("form[data-confirm]").forEach(function (form) {
			form.addEventListener("submit", function (event) {
				if (form.dataset.confirmed === "true") { form.dataset.confirmed = "false"; return; }
				event.preventDefault();
				pendingForm = form;
				const action = form.getAttribute("action") || "";
				const isReversal = /\/reverse(\b|$)/.test(action);
				const isDanger = isReversal || /delete|purge|permanent|remove|restore this backup/i.test(form.dataset.confirm + " " + action);
				const kind = /\/restore/.test(action) && !/admin\/restore/.test(action) ? "restore" : isReversal ? "reverse" : isDanger ? "danger" : "confirm";
				pendingNeedsReason = isReversal;
				if (title) title.textContent = { reverse: "Reverse this transaction?", restore: "Restore this record?", danger: "Are you sure?", confirm: "Please confirm" }[kind];
				if (message) message.textContent = form.dataset.confirm || "";
				if (notice) {
					notice.hidden = kind === "confirm";
					notice.querySelector("span").textContent = kind === "reverse"
						? "The transaction is kept and marked as reversed; stock and balances update and the audit log records it."
						: kind === "restore" ? "The record returns to active records and the audit log records it."
						: "This cannot be undone.";
				}
				if (reasonBlock) reasonBlock.hidden = !pendingNeedsReason;
				if (reasonLabel) reasonLabel.textContent = "Reason for the reversal";
				if (reversalReason) { reversalReason.value = ""; reversalReason.placeholder = "Example: Duplicate or incorrect transaction"; reversalReason.classList.remove("is-invalid"); }
				if (confirmButton) {
					confirmButton.textContent = { reverse: "Reverse transaction", restore: "Restore", danger: "Yes, continue", confirm: "Confirm" }[kind];
					confirmButton.className = "btn " + ({ reverse: "btn-warning", restore: "btn-success", danger: "btn-danger", confirm: "btn-primary" }[kind]);
				}
				modal.show();
			});
		});
		modalElement.addEventListener("shown.bs.modal", function () { (pendingNeedsReason && reversalReason ? reversalReason : confirmButton).focus(); });
		if (confirmButton) confirmButton.addEventListener("click", function () {
			if (!pendingForm) return;
			if (pendingNeedsReason) {
				const reason = reversalReason ? reversalReason.value.trim() : "";
				if (!reason) { if (reversalReason) { reversalReason.classList.add("is-invalid"); reversalReason.focus(); } return; }
				let field = pendingForm.querySelector('input[name="reason"]');
				if (!field) { field = document.createElement("input"); field.type = "hidden"; field.name = "reason"; pendingForm.appendChild(field); }
				field.value = reason;
			}
			const form = pendingForm;
			pendingForm = null;
			form.dataset.confirmed = "true";
			modal.hide();
			form.requestSubmit();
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
			if (reason && !reason.value.trim()) { event.preventDefault(); reason.classList.add("is-invalid"); reason.focus(); }
		});
	}
	document.querySelectorAll("form").forEach(function (form) {
		form.addEventListener("submit", function (event) {
			if (event.defaultPrevented || form.id === "loginForm" || (form.method || "").toLowerCase() !== "post") return;
			const button = event.submitter || form.querySelector("button[type='submit'], button:not([type])");
			if (!button || button.disabled) return;
			// Disable after the browser has captured the submitter's name/value.
			window.setTimeout(function () {
				button.disabled = true;
				button.dataset.originalText = button.innerHTML;
				button.innerHTML = '<span class="spinner-border spinner-border-sm me-1" aria-hidden="true"></span> Processing...';
			}, 0);
		});
	});
	// Coming back with the browser's Back button must not show buttons still "Processing...".
	window.addEventListener("pageshow", function (event) {
		if (!event.persisted) return;
		document.querySelectorAll("button[data-original-text]").forEach(function (button) {
			button.disabled = false;
			button.innerHTML = button.dataset.originalText;
			delete button.dataset.originalText;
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

	// Tie each visible form label to its field (many templates write <label> without for=), so clicking the label
	// focuses the field and screen readers announce the field's name.
	let autoId = 0;
	document.querySelectorAll("label.form-label:not([for])").forEach(function (label) {
		const scope = label.parentElement;
		const field = scope && scope.querySelector("input:not([type=hidden]), select, textarea");
		if (!field || label.contains(field)) return;
		if (!field.id) field.id = "fld-" + (field.name || "field").replace(/[^a-z0-9_-]/gi, "") + "-" + (++autoId);
		label.htmlFor = field.id;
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
    var url = new URL(a.href, location.href);
    if (url.origin !== location.origin) return;
    if (url.pathname === location.pathname && url.search === location.search && url.hash) return;
    loader.style.transform = 'scaleX(.72)';
    loader.style.opacity = '1';
  });
  window.addEventListener('pageshow', function () {
    loader.style.transform = 'scaleX(1)';
    setTimeout(function () { loader.style.opacity = '0'; }, 280);
  });

  /* ── Stat cards: animated count-up ──────────────────────────────── */
  if (!window.matchMedia('(prefers-reduced-motion:reduce)').matches) {
    var countEls = document.querySelectorAll('.stat-card .stat-value');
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

