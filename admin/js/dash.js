/* ============================================================
   Khan's Restaurant — owner dashboard (dash.js)
   Full management system over the shared GitHub database:
   dashboard stats, orders, menu, categories, offers, reviews,
   restaurant info, homepage, website settings, QR, security.
   Every change syncs to the customer website within seconds.
   ============================================================ */
(function () {
  "use strict";

  var db = null;
  var editDishId = null, editOrderId = null, editOfferId = null, editReviewId = null;
  var dirty = false;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function money(n) { return "₹" + Number(n || 0); }
  function uid(p) { return (p || "id") + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  function toast(msg, isErr) {
    var t = $("toast");
    t.textContent = msg;
    t.classList.toggle("err", !!isErr);
    t.classList.add("show");
    clearTimeout(t._tm);
    t._tm = setTimeout(function () { t.classList.remove("show"); }, 4000);
  }
  function markDirty() {
    dirty = true;
    $("dirtyNote").textContent = "Unsaved changes — press Save";
  }
  function clearDirty() {
    dirty = false;
    $("dirtyNote").textContent = "All changes saved ✓";
  }

  function sha256(text) {
    if (window.crypto && crypto.subtle && window.TextEncoder) {
      return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (buf) {
        return Array.prototype.map.call(new Uint8Array(buf), function (b) {
          return ("0" + b.toString(16)).slice(-2);
        }).join("");
      });
    }
    var h = 5381;
    for (var i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
    return Promise.resolve("fallback" + Math.abs(h));
  }

  /* ================= LOGIN ================= */
  $("loginForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var pin = $("pinInput").value;
    sha256(pin).then(function (hash) {
      var want = (db.settings || {}).adminPinHash;
      if (want && hash !== want && ("plain:" + pin) !== want) {
        return toast("Wrong PIN. Try again.", true);
      }
      localStorage.setItem("kr_dash_pin", "1");
      $("pinInput").value = "";
      enterDash();
    });
  });

  function enterDash() {
    $("loginView").hidden = true;
    $("dashView").hidden = false;
    renderAll();
    clearDirty();
    if (!window.__intakeStarted) { window.__intakeStarted = true; intakeStart(); }
  }

  $("logoutBtn").addEventListener("click", function () {
    localStorage.removeItem("kr_dash_pin");
    location.reload();
  });

  /* ================= NAV ================= */
  function showSection(id) {
    document.querySelectorAll(".page").forEach(function (p) { p.hidden = p.id !== id; });
    document.querySelectorAll("#sideNav button").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-sec") === id);
    });
    $("sidebar").classList.remove("open");
    window.scrollTo(0, 0);
  }
  $("sideNav").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-sec]");
    if (b) showSection(b.getAttribute("data-sec"));
  });
  document.querySelectorAll("[data-go]").forEach(function (b) {
    b.addEventListener("click", function () { showSection(b.getAttribute("data-go")); });
  });
  $("sideToggle").addEventListener("click", function () { $("sidebar").classList.toggle("open"); });

  /* ================= THEME ================= */
  function applyTheme(dark) {
    document.body.classList.toggle("dark", dark);
    $("themeToggle").textContent = dark ? "☀️ Light mode" : "🌙 Dark mode";
    localStorage.setItem("kr_dash_theme", dark ? "dark" : "light");
  }
  $("themeToggle").addEventListener("click", function () {
    applyTheme(!document.body.classList.contains("dark"));
  });

  /* ================= RENDER ALL ================= */
  function renderAll() {
    renderStats();
    renderOrders();
    renderDishes();
    renderCats();
    renderOffersList();
    renderReviewsList();
    fillInfo();
    fillHomepage();
    fillSettings();
    fillSecurity();
  }

  /* ---------- dashboard ---------- */
  function renderStats() {
    var orders = db.orders || [];
    var live = orders.filter(function (o) { return o.status !== "Cancelled"; });
    var today = new Date().toDateString();
    var todayN = live.filter(function (o) { return new Date(o.ts).toDateString() === today; }).length;
    $("stDishes").textContent = (db.dishes || []).length;
    $("stCats").textContent = (db.categories || []).length;
    $("stOrders").textContent = orders.length;
    $("stToday").textContent = todayN;
    $("stRevenue").textContent = money(live.reduce(function (s, o) { return s + Number(o.total || 0); }, 0));
    $("brandName").textContent = (db.settings && db.settings.name) || "Khan's";

    var recent = orders.slice().sort(function (a, b) { return b.ts - a.ts; }).slice(0, 6);
    $("recentOrders").innerHTML = recent.length ? "" : '<p class="muted">No orders yet.</p>';
    recent.forEach(function (o) {
      var d = document.createElement("div");
      d.className = "item";
      d.innerHTML = '<div class="who"><b>' + esc(o.name || "Customer") + '</b><span>' +
        esc(new Date(o.ts).toLocaleString()) + " · " + money(o.total) + "</span></div>" +
        '<span class="status-select">' + esc(o.status || "Pending") + "</span>";
      $("recentOrders").appendChild(d);
    });

    var qty = {};
    live.forEach(function (o) {
      (o.items || []).forEach(function (it) {
        qty[it.name] = (qty[it.name] || 0) + Number(it.qty || 1);
      });
    });
    var top = Object.keys(qty).sort(function (a, b) { return qty[b] - qty[a]; }).slice(0, 6);
    if (!top.length) {
      top = (db.dishes || []).filter(function (d) { return d.popular; }).map(function (d) { return d.name; });
    }
    $("popularDishes").innerHTML = top.length ? "" : '<p class="muted">No data yet.</p>';
    top.forEach(function (name) {
      var d = document.createElement("div");
      d.className = "item";
      d.innerHTML = '<div class="who"><b>' + esc(name) + '</b><span>' +
        (qty[name] ? qty[name] + " ordered" : "marked popular") + "</span></div>";
      $("popularDishes").appendChild(d);
    });
  }

  /* ---------- orders ---------- */
  function renderOrders() {
    var filter = $("orderFilter").value;
    var rows = (db.orders || []).slice().sort(function (a, b) { return b.ts - a.ts; });
    if (filter !== "all") rows = rows.filter(function (o) { return o.status === filter; });
    var body = $("ordersBody");
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="8" class="muted center">No orders here.</td></tr>';
      return;
    }
    body.innerHTML = "";
    rows.forEach(function (o) {
      var tr = document.createElement("tr");
      var items = (o.items || []).map(function (it) { return esc(it.qty + " x " + it.name); }).join("<br>");
      tr.innerHTML =
        "<td>" + esc(new Date(o.ts).toLocaleString()) + "</td>" +
        '<td><b>' + esc(o.id) + "</b></td>" +
        "<td>" + esc(o.name) + '<br><a href="tel:' + esc(String(o.phone || "").replace(/\s/g, "")) + '" style="color:var(--primary);font-weight:600">' + esc(o.phone || "") + "</a></td>" +
        "<td>" + items + "</td>" +
        "<td><b>" + money(o.total) + "</b></td>" +
        "<td>" + esc(o.mode === "delivery" ? "Delivery" : "Pickup") +
          (o.address ? '<br><span class="muted">' + esc(o.address) + "</span>" : "") +
          (o.notes ? '<br><span class="muted">“' + esc(o.notes) + '”</span>' : "") + "</td>" +
        "<td></td><td></td>";

      var sel = document.createElement("select");
      sel.className = "status-select";
      ["Pending", "Accepted", "Preparing", "Ready", "Delivered", "Cancelled"].forEach(function (s) {
        var opt = document.createElement("option");
        opt.value = s; opt.textContent = s;
        if ((o.status || "Pending") === s) opt.selected = true;
        sel.appendChild(opt);
      });
      sel.addEventListener("change", function () {
        o.status = sel.value;
        persist("order " + o.id + " → " + sel.value).then(renderAll);
      });
      tr.children[6].appendChild(sel);

      var acts = document.createElement("div");
      acts.className = "row-actions";
      acts.innerHTML =
        '<button class="btn-small" data-a="edit">Edit</button>' +
        '<button class="btn-small" data-a="print">🖨 Receipt</button>' +
        '<button class="btn-small" data-a="del">Delete</button>';
      acts.addEventListener("click", function (e) {
        var a = e.target.getAttribute && e.target.getAttribute("data-a");
        if (a === "edit") openOrderForm(o);
        if (a === "print") printReceipt(o);
        if (a === "del" && confirm("Delete order " + o.id + "?")) {
          db.orders = db.orders.filter(function (x) { return x !== o; });
          persist("deleted order " + o.id).then(renderAll);
        }
      });
      tr.children[7].appendChild(acts);
      body.appendChild(tr);
    });
  }

  function openOrderForm(o) {
    editOrderId = o ? o.id : null;
    $("orderFormTitle").textContent = o ? ("Edit order " + o.id) : "Add order";
    $("orderFormCard").hidden = false;
    $("nName").value = o ? (o.name || "") : "";
    $("nPhone").value = o ? (o.phone || "") : "";
    $("nMode").value = o ? (o.mode || "pickup") : "pickup";
    $("nAddr").value = o ? (o.address || "") : "";
    $("nNotes").value = o ? (o.notes || "") : "";
    $("nStatus").value = o ? (o.status || "Pending") : "Pending";
    $("nItems").value = o ? (o.items || []).map(function (it) {
      return it.name + " x " + it.qty + " x " + it.price;
    }).join("\n") : "";
    showSection("secOrders");
  }

  function parseItems(text) {
    return text.split("\n").map(function (line) {
      var m = line.match(/^(.+?)\s*[x×]\s*(\d+)\s*[x×]\s*(\d+)/i);
      if (!m) return null;
      return { name: m[1].trim(), qty: parseInt(m[2], 10), price: parseInt(m[3], 10) };
    }).filter(Boolean);
  }

  $("addOrderBtn").addEventListener("click", function () { openOrderForm(null); });
  $("cancelOrderBtn").addEventListener("click", function () { $("orderFormCard").hidden = true; editOrderId = null; });
  $("saveOrderBtn").addEventListener("click", function () {
    var items = parseItems($("nItems").value);
    if (!items.length) return toast("Add at least one item (Name x qty x price).", true);
    var total = items.reduce(function (s, it) { return s + it.qty * it.price; }, 0);
    var data = {
      name: $("nName").value.trim() || "Customer",
      phone: $("nPhone").value.trim(),
      mode: $("nMode").value,
      address: $("nAddr").value.trim(),
      notes: $("nNotes").value.trim(),
      status: $("nStatus").value,
      items: items,
      total: total
    };
    if (editOrderId) {
      var o = db.orders.filter(function (x) { return x.id === editOrderId; })[0];
      Object.assign(o, data);
    } else {
      data.id = "K" + String(Date.now()).slice(-6);
      data.ts = Date.now();
      db.orders = db.orders || [];
      db.orders.push(data);
    }
    $("orderFormCard").hidden = true;
    editOrderId = null;
    persist("saved order").then(renderAll);
  });

  function printReceipt(o) {
    var w = window.open("", "_blank", "width=380,height=640");
    if (!w) return toast("Allow pop-ups to print receipts.", true);
    var rows = (o.items || []).map(function (it) {
      return "<tr><td>" + esc(it.qty + " x " + it.name) + "</td><td style='text-align:right'>" + money(it.qty * it.price) + "</td></tr>";
    }).join("");
    w.document.write(
      "<html><head><title>Receipt " + esc(o.id) + "</title></head><body style='font-family:monospace;padding:18px'>" +
      "<h2 style='text-align:center;margin:0'>" + esc((db.settings || {}).name || "Khan's Restaurant") + "</h2>" +
      "<p style='text-align:center'>" + esc((db.settings || {}).address || "") + "</p>" +
      "<p style='text-align:center'>Order " + esc(o.id) + " · " + esc(new Date(o.ts).toLocaleString()) + "</p><hr>" +
      "<p>" + esc(o.name) + " · " + esc(o.phone || "") + "<br>" + esc(o.mode === "delivery" ? "Delivery: " + (o.address || "") : "Pickup") + "</p>" +
      "<table style='width:100%'>" + rows + "</table><hr>" +
      "<p style='text-align:right'><b>Total: " + money(o.total) + "</b></p>" +
      (o.notes ? "<p>Notes: " + esc(o.notes) + "</p>" : "") +
      "<p style='text-align:center'>Thank you! 🙏</p>" +
      "<script>window.onload=function(){window.print()}<\/script></body></html>");
    w.document.close();
  }

  $("orderFilter").addEventListener("change", renderOrders);

  /* ---------- live order intake (ntfy.sh channel) ---------- */
  var NTFY_TOPIC = "khan-orders-9f27c4";
  var seenOrders = {};

  function ingestOrder(o) {
    if (!o || !o.id || seenOrders[o.id]) return;
    seenOrders[o.id] = 1;
    db.orders = db.orders || [];
    db.orders.unshift(o);
    persist("new web order " + o.id).then(function () {
      renderAll();
      toast("\u{1F514} New order from " + (o.name || "a customer") + " \u2014 " + money(o.total));
    });
  }

  function intakeStart() {
    // Primary live channel: webhook.site inbox, read through r.jina.ai (CORS-enabled reader)
    var seenReq = {};
    function pump() {
      var wid = (db.channel && db.channel.webhookId) || "89c60fe6-dfee-4d01-9fe5-80685f33546f";
      var api = "https://webhook.site/token/" + wid + "/requests?token=" + wid + "&cb=" + Date.now();
      fetch("https://r.jina.ai/" + api, { cache: "no-store" })
        .then(function (r) { return r.ok ? r.text() : ""; })
        .then(function (txt) {
          if (!txt) return;
          var start = txt.indexOf("{\"data\"");
          if (start < 0) start = txt.indexOf("{");
          if (start < 0) return;
          var data;
          try { data = JSON.parse(txt.slice(start)); } catch (e) { return; }
          var list = (data && data.data) || [];
          list.forEach(function (req) {
            if (!req || seenReq[req.uuid]) return;
            seenReq[req.uuid] = 1;
            var body = req.content || "";
            var idx = body.indexOf("KR_ORDER ");
            if (idx < 0) return;
            try {
              var o = JSON.parse(body.slice(idx + 9));
              if (o && o.id && !seenOrders[o.id]) ingestOrder(o);
            } catch (e) {}
          });
        }).catch(function () {});
    }
    pump();
    setInterval(pump, 20000);
    // Backup channel: ntfy (works only where anonymous publish is allowed)
    try {
      var es = new EventSource("https://ntfy.sh/" + NTFY_TOPIC + "/json");
      es.onmessage = function (ev) {
        try {
          var msg = JSON.parse(ev.data);
          if (msg && msg.message && msg.message.indexOf("KR_ORDER ") === 0) {
            ingestOrder(JSON.parse(msg.message.slice(9)));
          }
        } catch (e) {}
      };
      es.onerror = function () { /* stream drops are fine \u2014 the poller covers it */ };
    } catch (e) {}
    setInterval(function () {
      fetch("https://ntfy.sh/" + NTFY_TOPIC + "/json?poll=1&since=60m", { cache: "no-store" })
        .then(function (r) { return r.ok ? r.text() : ""; })
        .then(function (txt) {
          txt.split("\n").forEach(function (line) {
            if (!line.trim()) return;
            try {
              var msg = JSON.parse(line);
              if (msg && msg.message && msg.message.indexOf("KR_ORDER ") === 0) {
                ingestOrder(JSON.parse(msg.message.slice(9)));
              }
            } catch (e) {}
          });
        }).catch(function () {});
    }, 25000);
  }

  /* ---------- paste importer (WhatsApp / phone orders) ---------- */
  $("pasteBtn").addEventListener("click", function () {
    var text = $("pasteBox").value.trim();
    if (!text) return toast("Paste the order text first.", true);
    var items = parseItems(text.replace(/Rs\.?\s*/gi, "").replace(/[₹]/g, ""));
    if (!items.length) {
      // tolerate "2 Butter Chicken 840" style lines
      items = text.split("\n").map(function (line) {
        var m = line.match(/^(\d+)\s+(.+?)\s+(\d{2,6})$/);
        return m ? { qty: parseInt(m[1], 10), name: m[2].trim(), price: Math.round(parseInt(m[3], 10) / parseInt(m[1], 10)) } : null;
      }).filter(Boolean);
    }
    if (!items.length) return toast("Could not find items like \u201c2 x Butter Chicken x 420\u201d.", true);
    var nameM = text.match(/name\s*[:\-]?\s*([^\n,;]{2,30})/i);
    var phoneM = text.match(/(\+?\d[\d\s-]{8,14}\d)/);
    var order = {
      id: "K" + String(Date.now()).slice(-6),
      ts: Date.now(),
      name: nameM ? nameM[1].trim() : "Customer",
      phone: phoneM ? phoneM[1].trim() : "",
      mode: /deliver/i.test(text) ? "delivery" : "pickup",
      address: "",
      notes: "added from message",
      items: items,
      total: items.reduce(function (s, it) { return s + it.qty * it.price; }, 0),
      status: "Pending"
    };
    db.orders = db.orders || [];
    db.orders.unshift(order);
    $("pasteBox").value = "";
    persist("added order " + order.id).then(function () {
      renderAll();
      toast("Order " + order.id + " added \u2014 " + money(order.total));
    });
  });
  $("csvBtn").addEventListener("click", function () {
    var rows = [["id", "datetime", "name", "phone", "mode", "address", "notes", "items", "total", "status"]];
    (db.orders || []).forEach(function (o) {
      rows.push([o.id, new Date(o.ts).toLocaleString(), o.name, o.phone, o.mode || "pickup",
        o.address || "", o.notes || "",
        (o.items || []).map(function (it) { return it.qty + " x " + it.name; }).join("; "),
        o.total, o.status || "Pending"]);
    });
    var csv = rows.map(function (r) {
      return r.map(function (c) { return '"' + String(c == null ? "" : c).replace(/"/g, '""') + '"'; }).join(",");
    }).join("\n");
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "khan-orders.csv";
    a.click();
  });

  /* ---------- dishes ---------- */
  function renderDishes() {
    var body = $("dishesBody");
    body.innerHTML = "";
    var cats = db.categories || [];
    (db.dishes || []).slice().sort(function (a, b) { return (a.position || 0) - (b.position || 0); }).forEach(function (d) {
      var catName = (cats.filter(function (c) { return c.id === d.category; })[0] || {}).name || d.category;
      var tr = document.createElement("tr");
      tr.innerHTML =
        "<td><b>" + (d.veg ? "🟢" : "🔴") + " " + esc(d.name) + "</b><br><span class='muted'>" + esc((d.description || "").slice(0, 70)) + "</span></td>" +
        "<td>" + esc(catName) + "</td>" +
        "<td><b>" + money(d.price) + "</b>" + (d.discount > 0 ? "<br><span class='muted'>" + esc(d.discount <= 100 ? d.discount + "% off" : money(d.discount) + " off") + "</span>" : "") + "</td>" +
        '<td class="flags">' +
          (d.popular ? "<span>★ Popular</span>" : "") +
          (d.available === false ? "<span>⛔ Sold out</span>" : "<span>✅ Available</span>") +
          (d.sizes && d.sizes.length ? "<span>📏 Sizes</span>" : "") +
        "</td>" +
        "<td></td>";
      var acts = document.createElement("div");
      acts.className = "row-actions";
      acts.innerHTML = '<button class="btn-small" data-a="edit">Edit</button><button class="btn-small" data-a="del">Delete</button>';
      acts.addEventListener("click", function (e) {
        var a = e.target.getAttribute && e.target.getAttribute("data-a");
        if (a === "edit") openDishForm(d);
        if (a === "del" && confirm('Delete "' + d.name + '"? This removes it from the website.')) {
          db.dishes = db.dishes.filter(function (x) { return x !== d; });
          persist("deleted dish " + d.name).then(renderAll);
        }
      });
      tr.children[4].appendChild(acts);
      body.appendChild(tr);
    });

    var sel = $("dCategory");
    sel.innerHTML = "";
    (db.categories || []).forEach(function (c) {
      var o = document.createElement("option");
      o.value = c.id; o.textContent = c.name;
      sel.appendChild(o);
    });
  }

  function openDishForm(d) {
    editDishId = d ? d.id : null;
    $("dishFormTitle").textContent = d ? ("Edit: " + d.name) : "Add dish";
    $("dishFormCard").hidden = false;
    $("dName").value = d ? d.name : "";
    $("dCategory").value = d ? d.category : ((db.categories[0] || {}).id || "");
    $("dPrice").value = d ? d.price : "";
    $("dDiscount").value = d ? (d.discount || 0) : 0;
    $("dDesc").value = d ? (d.description || "") : "";
    $("dImage").value = d ? (d.image || "") : "";
    $("dVeg").checked = d ? !!d.veg : false;
    $("dPopular").checked = d ? !!d.popular : false;
    $("dAvailable").checked = d ? d.available !== false : true;
    $("dSizes").value = d && d.sizes ? d.sizes.map(function (s) { return s.name + " = " + s.price; }).join("\n") : "";
    showSection("secMenu");
  }

  $("addDishBtn").addEventListener("click", function () { openDishForm(null); });
  $("cancelDishBtn").addEventListener("click", function () { $("dishFormCard").hidden = true; editDishId = null; });
  $("saveDishBtn").addEventListener("click", function () {
    var name = $("dName").value.trim();
    if (!name) return toast("Dish name is required.", true);
    var sizes = $("dSizes").value.split("\n").map(function (line) {
      var m = line.match(/^(.+?)\s*=\s*(\d+)/);
      return m ? { name: m[1].trim(), price: parseInt(m[2], 10) } : null;
    }).filter(Boolean);
    var data = {
      name: name,
      category: $("dCategory").value,
      price: parseInt($("dPrice").value, 10) || 0,
      discount: parseInt($("dDiscount").value, 10) || 0,
      description: $("dDesc").value.trim(),
      image: $("dImage").value.trim(),
      veg: $("dVeg").checked,
      popular: $("dPopular").checked,
      available: $("dAvailable").checked,
      sizes: sizes
    };
    if (editDishId) {
      var d = db.dishes.filter(function (x) { return x.id === editDishId; })[0];
      Object.assign(d, data);
    } else {
      data.id = uid("dish");
      data.position = (db.dishes || []).length + 1;
      db.dishes = db.dishes || [];
      db.dishes.push(data);
    }
    $("dishFormCard").hidden = true;
    editDishId = null;
    persist("saved dish " + name).then(renderAll);
  });

  /* ---------- categories ---------- */
  function renderCats() {
    var wrap = $("catsList");
    wrap.innerHTML = "";
    (db.categories || []).slice().sort(function (a, b) { return (a.position || 0) - (b.position || 0); }).forEach(function (c, idx) {
      var item = document.createElement("div");
      item.className = "item";
      item.innerHTML =
        '<div class="who" style="flex:1">' +
        '<input data-f="name" value="' + esc(c.name) + '" maxlength="40" style="max-width:220px">' +
        '<input data-f="image" value="' + esc(c.image || "") + '" maxlength="300" placeholder="image URL" style="margin-top:6px">' +
        '</div>' +
        '<div class="row-actions">' +
        '<label class="check tiny">Order <input data-f="position" type="number" value="' + (c.position || idx + 1) + '" min="1" style="width:70px"></label>' +
        '<button class="btn-small" data-a="up">▲</button><button class="btn-small" data-a="down">▼</button>' +
        '<button class="btn-small" data-a="del">Delete</button></div>';
      item.addEventListener("input", function () {
        c.name = item.querySelector('[data-f=name]').value;
        c.image = item.querySelector('[data-f=image]').value;
        c.position = parseInt(item.querySelector('[data-f=position]').value, 10) || 1;
        markDirty();
      });
      item.addEventListener("click", function (e) {
        var a = e.target.getAttribute && e.target.getAttribute("data-a");
        if (a === "up" || a === "down") {
          var list = (db.categories || []).slice().sort(function (x, y) { return (x.position || 0) - (y.position || 0); });
          var i = list.indexOf(c), j = a === "up" ? i - 1 : i + 1;
          if (j >= 0 && j < list.length) {
            var tmp = list[i].position; list[i].position = list[j].position; list[j].position = tmp;
            if (!list[i].position || !list[j].position) { list.forEach(function (x, k2) { x.position = k2 + 1; }); }
            renderCats(); markDirty();
          }
        }
        if (a === "del") {
          if (!confirm('Delete category "' + c.name + '"? Its dishes move to the first category.')) return;
          var first = (db.categories || []).filter(function (x) { return x !== c; })[0];
          (db.dishes || []).forEach(function (d) { if (d.category === c.id && first) d.category = first.id; });
          db.categories = db.categories.filter(function (x) { return x !== c; });
          persist("deleted category " + c.name).then(renderAll);
        }
      });
      wrap.appendChild(item);
    });
    if (!(db.categories || []).length) wrap.innerHTML = '<p class="muted">No categories yet.</p>';
  }

  $("addCatBtn").addEventListener("click", function () {
    db.categories = db.categories || [];
    db.categories.push({ id: uid("cat"), name: "New category", image: "", position: db.categories.length + 1 });
    renderCats();
    markDirty();
  });

  /* ---------- offers ---------- */
  function renderOffersList() {
    var wrap = $("offersList");
    wrap.innerHTML = "";
    (db.offers || []).forEach(function (o) {
      var item = document.createElement("div");
      item.className = "item";
      item.innerHTML =
        '<div class="who"><b>' + esc(o.title) + '</b><span>' +
        esc((o.type === "fixed" ? money(o.value) : o.value + "%") + (o.code ? " · " + o.code : "") +
        ((o.startsAt || o.endsAt) ? " · " + (o.startsAt || "…") + " → " + (o.endsAt || "…") : "")) + "</span></div>" +
        '<div class="row-actions"><span class="status-select">' + (o.active !== false ? "Active" : "Hidden") + "</span>" +
        '<button class="btn-small" data-a="edit">Edit</button><button class="btn-small" data-a="del">Delete</button></div>';
      item.addEventListener("click", function (e) {
        var a = e.target.getAttribute && e.target.getAttribute("data-a");
        if (a === "edit") openOfferForm(o);
        if (a === "del" && confirm('Delete offer "' + o.title + '"?')) {
          db.offers = db.offers.filter(function (x) { return x !== o; });
          persist("deleted offer").then(renderAll);
        }
      });
      wrap.appendChild(item);
    });
    if (!(db.offers || []).length) wrap.innerHTML = '<p class="muted">No offers yet. Create one!</p>';
  }
  function openOfferForm(o) {
    editOfferId = o ? (o.id || o.title) : null;
    $("offerFormCard").hidden = false;
    $("ofTitle").value = o ? o.title : "";
    $("ofCode").value = o ? (o.code || "") : "";
    $("ofType").value = o ? (o.type || "percent") : "percent";
    $("ofValue").value = o ? (o.value || "") : "";
    $("ofStart").value = o ? (o.startsAt || "") : "";
    $("ofEnd").value = o ? (o.endsAt || "") : "";
    $("ofDesc").value = o ? (o.description || "") : "";
    $("ofActive").checked = o ? o.active !== false : true;
    showSection("secOffers");
  }
  $("addOfferBtn").addEventListener("click", function () { openOfferForm(null); });
  $("cancelOfferBtn").addEventListener("click", function () { $("offerFormCard").hidden = true; editOfferId = null; });
  $("saveOfferBtn").addEventListener("click", function () {
    var title = $("ofTitle").value.trim();
    if (!title) return toast("Offer title is required.", true);
    var data = {
      title: title,
      code: $("ofCode").value.trim(),
      type: $("ofType").value,
      value: parseFloat($("ofValue").value) || 0,
      startsAt: $("ofStart").value,
      endsAt: $("ofEnd").value,
      description: $("ofDesc").value.trim(),
      active: $("ofActive").checked
    };
    if (editOfferId) {
      var o = (db.offers || []).filter(function (x) { return (x.id || x.title) === editOfferId; })[0];
      if (o) Object.assign(o, data);
    } else {
      data.id = uid("offer");
      db.offers = db.offers || [];
      db.offers.push(data);
    }
    $("offerFormCard").hidden = true;
    editOfferId = null;
    persist("saved offer").then(renderAll);
  });

  /* ---------- reviews ---------- */
  function renderReviewsList() {
    var wrap = $("reviewsList");
    wrap.innerHTML = "";
    (db.reviews || []).forEach(function (r) {
      var item = document.createElement("div");
      item.className = "item";
      item.innerHTML =
        '<div class="who"><b>' + esc(r.name) + " · " + "★★★★★".slice(0, r.rating || 5) + '</b><span>' + esc((r.text || "").slice(0, 90)) + "</span></div>" +
        '<div class="row-actions"><button class="btn-small" data-a="toggle">' + (r.approved !== false ? "Hide" : "Approve") + "</button>" +
        '<button class="btn-small" data-a="del">Delete</button></div>';
      item.addEventListener("click", function (e) {
        var a = e.target.getAttribute && e.target.getAttribute("data-a");
        if (a === "toggle") {
          r.approved = r.approved === false;
          persist("review visibility").then(renderAll);
        }
        if (a === "del" && confirm("Delete this review?")) {
          db.reviews = db.reviews.filter(function (x) { return x !== r; });
          persist("deleted review").then(renderAll);
        }
      });
      wrap.appendChild(item);
    });
    if (!(db.reviews || []).length) wrap.innerHTML = '<p class="muted">No reviews yet.</p>';
  }
  $("addReviewBtn").addEventListener("click", function () { $("reviewFormCard").hidden = false; showSection("secReviews"); });
  $("cancelReviewBtn").addEventListener("click", function () { $("reviewFormCard").hidden = true; });
  $("saveReviewBtn").addEventListener("click", function () {
    var name = $("rvName").value.trim();
    if (!name) return toast("Customer name is required.", true);
    db.reviews = db.reviews || [];
    db.reviews.push({
      id: uid("rv"),
      name: name,
      rating: Math.max(1, Math.min(5, parseInt($("rvRating").value, 10) || 5)),
      text: $("rvText").value.trim(),
      approved: true
    });
    $("reviewFormCard").hidden = true;
    $("rvName").value = ""; $("rvText").value = "";
    persist("added review").then(renderAll);
  });

  /* ---------- info / homepage / settings forms ---------- */
  function fillInfo() {
    var s = db.settings || {};
    $("iName").value = s.name || "";
    $("iLogo").value = s.logo || "";
    $("iDesc").value = s.description || "";
    $("iPhone").value = s.phone || "";
    $("iWhatsapp").value = s.whatsapp || "";
    $("iEmail").value = s.email || "";
    $("iHours").value = s.hours || "";
    $("iClosed").value = s.closingDays || "";
    $("iAddress").value = s.address || "";
    $("iMap").value = s.mapQuery || "";
    $("iFb").value = (s.social || {}).facebook || "";
    $("iIg").value = (s.social || {}).instagram || "";
    $("iYt").value = (s.social || {}).youtube || "";
    $("iWaOrder").checked = s.whatsappOrdering !== false;
  }
  function collectInfo() {
    var s = db.settings = db.settings || {};
    s.name = $("iName").value.trim();
    s.logo = $("iLogo").value.trim();
    s.description = $("iDesc").value.trim();
    s.phone = $("iPhone").value.trim();
    s.whatsapp = $("iWhatsapp").value.trim();
    s.email = $("iEmail").value.trim();
    s.hours = $("iHours").value.trim();
    s.closingDays = $("iClosed").value.trim();
    s.address = $("iAddress").value.trim();
    s.mapQuery = $("iMap").value.trim();
    s.social = { facebook: $("iFb").value.trim(), instagram: $("iIg").value.trim(), youtube: $("iYt").value.trim() };
    s.whatsappOrdering = $("iWaOrder").checked;
  }

  function fillHomepage() {
    var h = db.homepage = db.homepage || {};
    $("hBanner").value = h.banner || "";
    $("hHeading").value = h.heading || "";
    $("hSub").value = h.subheading || "";
    $("hAnnounce").value = (db.settings || {}).announcement || "";
    var list = $("featuredList");
    list.innerHTML = "";
    (db.dishes || []).forEach(function (d) {
      var lab = document.createElement("label");
      lab.className = "check";
      lab.innerHTML = '<input type="checkbox" value="' + esc(d.id) + '"' +
        ((h.featured || []).indexOf(d.id) >= 0 ? " checked" : "") + "> " + esc(d.name);
      list.appendChild(lab);
    });
    document.querySelectorAll("[data-sec-t]").forEach(function (cb) {
      cb.checked = ((h.sections || {})[cb.getAttribute("data-sec-t")] !== false);
    });
  }
  function collectHomepage() {
    var h = db.homepage = db.homepage || {};
    h.banner = $("hBanner").value.trim();
    h.heading = $("hHeading").value.trim();
    h.subheading = $("hSub").value.trim();
    db.settings = db.settings || {};
    db.settings.announcement = $("hAnnounce").value.trim();
    h.featured = Array.prototype.slice.call($("featuredList").querySelectorAll("input:checked"))
      .map(function (i) { return i.value; });
    h.sections = {};
    document.querySelectorAll("[data-sec-t]").forEach(function (cb) {
      h.sections[cb.getAttribute("data-sec-t")] = cb.checked;
    });
  }

  function fillSettings() {
    var s = db.settings || {};
    $("sTitle").value = s.title || "";
    $("sFavicon").value = s.favicon || "";
    $("sFont").value = (s.theme || {}).font || "";
    $("sPrimary").value = (s.theme || {}).primary || "#14392b";
    $("sAccent").value = (s.theme || {}).accent || "#e08b2d";
    $("sFooter").value = s.footerNote || "";
  }
  function collectSettings() {
    var s = db.settings = db.settings || {};
    s.title = $("sTitle").value.trim();
    s.favicon = $("sFavicon").value.trim();
    s.footerNote = $("sFooter").value.trim();
    s.theme = { primary: $("sPrimary").value, accent: $("sAccent").value, font: $("sFont").value.trim() };
  }

  function fillSecurity() {
    $("ghStatus").textContent = KR_GH.hasToken()
      ? "✅ GitHub token saved — changes publish to your repository."
      : "⚠ No token saved — paste your GitHub token below.";
    $("qrUrl").textContent = location.protocol + "//" + location.host.replace("khan-restaurant-admin", "khan-restaurant-soura") + " — the live menu";
  }
  $("changePinBtn").addEventListener("click", function () {
    var p1 = $("secNewPin").value, p2 = $("secNewPin2").value;
    if (p1.length < 4) return toast("PIN must be at least 4 characters.", true);
    if (p1 !== p2) return toast("PINs do not match.", true);
    sha256(p1).then(function (hash) {
      db.settings = db.settings || {};
      db.settings.adminPinHash = hash;
      $("secNewPin").value = ""; $("secNewPin2").value = "";
      persist("changed admin PIN").then(function () { toast("PIN updated ✓"); });
    });
  });
  $("saveTokenBtn").addEventListener("click", function () {
    var t = $("ghToken").value.trim();
    if (!t) return toast("Paste a token first.", true);
    KR_GH.setToken(t);
    $("ghToken").value = "";
    fillSecurity();
    connectionBanner();
    toast("Token saved ✓");
  });
  $("testTokenBtn").addEventListener("click", function () {
    KR_GH.checkToken().then(function (user) {
      toast(user ? ("Connected as " + user.login + " ✓") : "Token invalid or expired.", !user);
    });
  });

  /* ---------- save all ---------- */
  function collectAll() {
    collectInfo();
    collectHomepage();
    collectSettings();
  }
  $("saveAllBtn").addEventListener("click", function () {
    collectAll();
    persist("dashboard update").then(function (ok) {
      if (ok) {
        renderAll();
        toast("Saved ✓ — the website updates within seconds.");
      }
    });
  });

  /* warn loudly when this device cannot save */
  function connectionBanner() {
    var old = document.getElementById("connBanner");
    if (old) old.remove();
    if (KR_GH.hasToken && KR_GH.hasToken()) return;
    var b = document.createElement("div");
    b.id = "connBanner";
    b.style.cssText = "position:fixed;bottom:0;left:0;right:0;background:#b3261e;color:#fff;padding:11px 16px;font:600 13px/1.45 system-ui,sans-serif;z-index:9999;text-align:center;pointer-events:none";
    b.textContent = "\u26A0 This device is NOT connected to GitHub \u2014 changes will NOT save. Tap your dashboard link (the #token= link) once, or paste the token in \u{1F512} Security.";
    document.body.appendChild(b);
  }
  connectionBanner();

  function persist(msg) {
    collectAll();
    return KR_GH.save(db, msg || "update").then(function () {
      clearDirty();
      return true;
    }).catch(function (err) {
      toast(err.message, true);
      return false;
    });
  }

  // mark dirty on any form input
  document.querySelectorAll(".page input, .page textarea, .page select").forEach(function (el) {
    el.addEventListener("input", markDirty);
    el.addEventListener("change", markDirty);
  });

  /* ================= BOOT ================= */
  applyTheme(localStorage.getItem("kr_dash_theme") === "dark");

  function boot(data) {
    db = data;
    db.orders = db.orders || [];
    db.offers = db.offers || [];
    db.reviews = db.reviews || [];
    db.dishes = db.dishes || [];
    db.categories = db.categories || [];
    (db.orders || []).forEach(function (o) { seenOrders[o.id] = 1; });
    if (localStorage.getItem("kr_dash_pin") === "1") enterDash();
    // live sync with the website (and other devices)
    KR_GH.subscribe(function (fresh) {
      if (!dirty && $("dashView").hidden === false) {
        // merge orders: database wins per id, but keep locally-received orders
        // that the bridge has not committed yet (they would vanish on every sync)
        var local = db.orders || [];
        db = fresh;
        var byId = {};
        (fresh.orders || []).forEach(function (o) { if (o && o.id) byId[o.id] = o; });
        local.forEach(function (o) { if (o && o.id && !byId[o.id]) byId[o.id] = o; });
        db.orders = Object.keys(byId).map(function (k) { return byId[k]; })
          .sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
        renderAll();
      }
    }, 15000);
  }

  KR_GH.load().then(boot).catch(function () {
    fetch("data/db.json").then(function (r) { return r.json(); }).then(boot).catch(function () {
      toast("Could not load the database. Check your internet connection.", true);
    });
  });
})();
