/* ============================================================
   Khan's Restaurant — customer site (app.js)
   Renders everything from the shared GitHub database and
   re-renders live when the owner saves changes in the dashboard.
   ============================================================ */
(function () {
  "use strict";

  var db = null;
  var cart = {};          // dish id -> {id, name, price, qty}
  var activeCat = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function money(n) { return "₹" + Number(n || 0); }

  /* ---------------- settings ---------------- */
  function applySettings(s) {
    document.title = s.title || (s.name + " | Soura, Srinagar");
    $("brandName").textContent = s.name || "Khan's Restaurant";
    $("brandMark").textContent = (s.name || "K").trim().charAt(0).toUpperCase();
    $("contactName").textContent = s.name || "Khan's Restaurant";
    $("footerNote").textContent = s.footerNote || ("© " + (s.name || "Khan's Restaurant"));

    if (s.theme) {
      if (s.theme.primary) document.documentElement.style.setProperty("--primary", s.theme.primary);
      if (s.theme.accent) document.documentElement.style.setProperty("--accent", s.theme.accent);
      if (s.theme.font) document.body.style.fontFamily = s.theme.font;
      if (s.theme.primary) $("themeColor").setAttribute("content", s.theme.primary);
    }
    if (s.favicon) $("favicon").href = s.favicon;
    if (s.logo) { $("aboutImg").src = s.logo; }

    // announcement
    var ann = (s.announcement || "").trim();
    $("announceBar").hidden = !ann;
    $("announceBar").textContent = ann;

    // hero
    var hp = db.homepage || {};
    $("heroHeading").textContent = hp.heading || s.tagline || "";
    $("heroSub").textContent = hp.subheading || s.description || "";
    $("heroKicker").textContent = s.address ? "Soura, Srinagar" : "";
    $("heroBg").style.backgroundImage = "url('" + (hp.banner || "images/hero.jpg") + "')";
    $("aboutDesc").textContent = s.description || "";

    // phone / whatsapp
    var dial = (s.phone || "").replace(/[^\d+]/g, "");
    $("heroCall").href = "tel:" + dial;
    $("contactPhone").href = "tel:" + dial;
    $("contactPhone").textContent = s.phone || "";
    var wa = (s.whatsapp || "").replace(/\D/g, "");
    $("contactWa").href = "https://wa.me/" + wa;

    // email
    var email = (s.email || "").trim();
    $("emailRow").hidden = !email;
    if (email) { $("contactEmail").textContent = email; $("contactEmail").href = "mailto:" + email; }

    // address + maps
    $("contactAddress").textContent = s.address || "";
    var maps = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(s.mapQuery || ((s.name || "") + " " + (s.address || "")));
    $("contactAddress").href = maps;
    $("mapBtn").href = maps;

    // hours
    $("contactHours").textContent = s.hours || "";
    $("chipHours").textContent = "🕘 " + (s.hours || "");
    var closed = (s.closingDays || "").trim();
    $("closedRow").hidden = !closed;
    $("chipClosed").hidden = !closed;
    if (closed) {
      $("contactClosed").textContent = "Closed: " + closed;
      $("chipClosed").textContent = "🚫 " + closed;
    }

    // socials
    var soc = $("socials");
    soc.innerHTML = "";
    (s.social && typeof s.social === "object" ? s.social : {}) &&
      Object.keys(s.social || {}).forEach(function (k) {
        if (s.social[k]) {
          var a = document.createElement("a");
          a.href = s.social[k];
          a.target = "_blank";
          a.rel = "noopener";
          a.textContent = k.charAt(0).toUpperCase() + k.slice(1);
          soc.appendChild(a);
        }
      });
  }

  /* ---------------- menu ---------------- */
  function dishCard(d) {
    var st = (db.settings && db.settings.name) || "";
    var cat = (db.categories || []).filter(function (c) { return c.id === d.category; })[0];
    var price = Number(d.price || 0);
    var after = d.discount > 0 ? Math.round(price - (d.discount <= 100 ? price * d.discount / 100 : d.discount)) : price;
    var el = document.createElement("article");
    el.className = "dish" + (d.available === false ? " soldout" : "");
    el.innerHTML =
      (d.image ? '<div class="dish-img" style="background-image:url(\'' + esc(d.image) + '\')"></div>' : "") +
      '<div class="dish-body">' +
        '<div class="dish-top">' +
          '<div class="dish-name"><span class="veg-dot' + (d.veg ? "" : " nonveg") + '"></span>' + esc(d.name) + '</div>' +
          '<div class="price">' + (after < price ? '<span class="old">' + money(price) + '</span>' : "") + money(after) + '</div>' +
        '</div>' +
        (d.popular || d.discount > 0 ?
          '<div style="margin:8px 0">' +
          (d.popular ? '<span class="tag popular">★ Popular</span> ' : "") +
          (d.discount > 0 ? '<span class="tag offer">' + esc(d.discount <= 100 ? d.discount + "% OFF" : money(d.discount) + " OFF") + '</span>' : "") +
          '</div>' : "") +
        '<p class="dish-desc">' + esc(d.description || "") + '</p>' +
        (d.sizes && d.sizes.length ?
          '<div style="display:flex;gap:6px;flex-wrap:wrap">' + d.sizes.map(function (sz) {
            return '<button class="tab" style="padding:5px 12px;font-size:.78rem" data-size="' + esc(sz.name) + '" data-price="' + Number(sz.price || 0) + '">' + esc(sz.name) + ' · ' + money(sz.price) + '</button>';
          }).join("") + '</div>' : "") +
        '<button class="btn primary add-btn">' + (d.available === false ? "Sold out" : "Add to order") + '</button>' +
      '</div>';

    var btn = el.querySelector(".add-btn");
    if (d.available === false) {
      btn.disabled = true;
      btn.style.opacity = ".6";
    } else {
      btn.addEventListener("click", function () {
        var chosen = after;
        var sizeBtn = el.querySelector("[data-size].active");
        if (sizeBtn) chosen = Number(sizeBtn.getAttribute("data-price")) || after;
        var key = d.id + (sizeBtn ? "@" + sizeBtn.getAttribute("data-size") : "");
        if (cart[key]) cart[key].qty += 1;
        else cart[key] = { id: d.id, name: d.name + (sizeBtn ? " (" + sizeBtn.getAttribute("data-size") + ")" : ""), price: chosen, qty: 1 };
        renderCart();
        showToast("✓ Added " + d.name + " to your order");
      });
    }
    el.querySelectorAll("[data-size]").forEach(function (sb) {
      sb.addEventListener("click", function () {
        el.querySelectorAll("[data-size]").forEach(function (o) { o.classList.remove("active"); });
        sb.classList.add("active");
      });
    });
    return el;
  }

  function renderMenu() {
    var cats = (db.categories || []).slice().sort(function (a, b) { return (a.position || 0) - (b.position || 0); });
    var dishes = (db.dishes || []).slice().sort(function (a, b) { return (a.position || 0) - (b.position || 0); });
    if (!activeCat && cats.length) activeCat = cats[0].id;

    var tabs = $("menuTabs");
    tabs.innerHTML = "";
    cats.forEach(function (c) {
      var b = document.createElement("button");
      b.className = "tab" + (c.id === activeCat ? " active" : "");
      b.textContent = c.name;
      b.addEventListener("click", function () { activeCat = c.id; renderMenu(); });
      tabs.appendChild(b);
    });

    var grid = $("menuGrid");
    grid.innerHTML = "";
    dishes.filter(function (d) { return d.category === activeCat; }).forEach(function (d) {
      grid.appendChild(dishCard(d));
    });
    if (!grid.children.length) {
      grid.innerHTML = '<p class="empty">Dishes coming soon to this section.</p>';
    }
  }

  /* ---------------- offers & reviews ---------------- */
  function renderOffers() {
    var offers = (db.offers || []).filter(function (o) { return o.active !== false; });
    var sec = $("offers");
    sec.hidden = !offers.length;
    $("navOffers").hidden = !offers.length;
    var grid = $("offerGrid");
    grid.innerHTML = "";
    offers.forEach(function (o) {
      var d = document.createElement("div");
      d.className = "offer-card";
      var dates = (o.startsAt || o.endsAt) ?
        '<div class="offer-meta">' + esc((o.startsAt ? "From " + o.startsAt : "") + (o.endsAt ? "  ·  till " + o.endsAt : "")) + '</div>' : "";
      d.innerHTML = "<h3>" + esc(o.title || "") + "</h3><p>" + esc(o.description || "") + "</p>" +
        '<div class="offer-meta">' + esc(o.type === "fixed" ? money(o.value) + " off" : (o.value + "% off")) + (o.code ? " · Code: " + esc(o.code) : "") + "</div>" + dates;
      grid.appendChild(d);
    });
  }

  function renderSpecials() {
    var ids = (db.homepage || {}).featured || [];
    var picks = (db.dishes || []).filter(function (d) { return ids.indexOf(d.id) >= 0 && d.available !== false; });
    if (!picks.length) picks = (db.dishes || []).filter(function (d) { return d.popular && d.available !== false; }).slice(0, 4);
    var sec = $("specials");
    sec.hidden = !picks.length;
    var row = $("specialsRow");
    row.innerHTML = "";
    picks.slice(0, 6).forEach(function (d) {
      var after = d.discount > 0 ? Math.round(d.price - (d.discount <= 100 ? d.price * d.discount / 100 : d.discount)) : d.price;
      var el = document.createElement("div");
      el.className = "special-card";
      el.innerHTML =
        (d.image ? '<div class="special-img" style="background-image:url(\'' + esc(d.image) + '\')"></div>' : '<div class="special-img none">🍽</div>') +
        '<div class="special-body"><b>' + esc(d.name) + '</b><span class="price">' + money(after) + '</span></div>';
      el.addEventListener("click", function () {
        if (cart[d.id]) cart[d.id].qty += 1;
        else cart[d.id] = { id: d.id, name: d.name, price: after, qty: 1 };
        renderCart();
        showToast("✓ Added " + d.name + " to your order");
      });
      row.appendChild(el);
    });
  }

  function renderReviews() {
    var reviews = (db.reviews || []).filter(function (r) { return r.approved !== false; });
    var sec = $("reviews");
    sec.hidden = !reviews.length;
    $("navReviews").hidden = !reviews.length;
    var grid = $("reviewGrid");
    grid.innerHTML = "";
    reviews.forEach(function (r) {
      var d = document.createElement("div");
      d.className = "review-card";
      var stars = "★★★★★".slice(0, Math.max(1, Math.min(5, r.rating || 5))) + "☆☆☆☆☆".slice(0, 5 - Math.max(1, Math.min(5, r.rating || 5)));
      d.innerHTML = '<div class="stars">' + stars + '</div><p>“' + esc(r.text || "") + '”</p><div class="review-who">— ' + esc(r.name || "Customer") + "</div>";
      grid.appendChild(d);
    });
  }

  /* ---------------- cart & checkout ---------------- */
  function cartCount() {
    return Object.keys(cart).reduce(function (s, k) { return s + cart[k].qty; }, 0);
  }
  function cartTotal() {
    return Object.keys(cart).reduce(function (s, k) { return s + cart[k].qty * cart[k].price; }, 0);
  }

  function showToast(msg) {
    var t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(t._tm);
    t._tm = setTimeout(function () { t.classList.remove("show"); }, 2600);
  }

  function renderCart() {
    $("cartCount").textContent = cartCount();
    $("fabCount").textContent = cartCount();
    $("cartTotal").textContent = money(cartTotal());
    // always-visible cart bar on the main screen
    var n = cartCount();
    $("cartBar").hidden = n === 0;
    $("cartBarCount").textContent = n + (n === 1 ? " item" : " items");
    $("cartBarTotal").textContent = money(cartTotal());
    var body = $("drawerItems");
    var keys = Object.keys(cart);
    if (!keys.length) {
      body.innerHTML = '<p class="empty">Your order is empty.<br>Add dishes from the menu! 🍛</p>';
    } else {
      body.innerHTML = "";
      keys.forEach(function (k) {
        var it = cart[k];
        var row = document.createElement("div");
        row.className = "cart-row";
        row.innerHTML =
          '<div><strong>' + esc(it.name) + '</strong><span class="sub">' + money(it.price) + " each</span></div>" +
          '<div class="qty"><button data-a="minus">−</button><b>' + it.qty + '</b><button data-a="plus">+</button><button data-a="del">✕</button></div>';
        row.addEventListener("click", function (e) {
          var a = e.target.getAttribute && e.target.getAttribute("data-a");
          if (!a) return;
          if (a === "plus") it.qty += 1;
          if (a === "minus") it.qty -= 1;
          if (a === "del" || it.qty <= 0) delete cart[k];
          renderCart();
        });
        body.appendChild(row);
      });
    }
    $("checkoutBtn").disabled = !keys.length;
    renderMenu(); // refresh "In order" states not needed; keep menu as is
  }

  function buildWaText(order) {
    var lines = ["*New order — " + (db.settings.name || "Khan's Restaurant") + "*", ""];
    order.items.forEach(function (it) {
      lines.push(it.qty + " x " + it.name + " — " + money(it.price * it.qty));
    });
    lines.push("", "Total: " + money(order.total));
    lines.push("Name: " + order.name);
    lines.push("Phone: " + order.phone);
    lines.push(order.mode === "delivery" ? "Delivery" : "Pickup");
    if (order.address) lines.push("Address: " + order.address);
    if (order.notes) lines.push("Notes: " + order.notes);
    return lines.join("\n");
  }

  function initOrderFlow() {
    function openDrawer() { $("drawer").classList.add("open"); $("overlay").classList.add("show"); }
    function closeAll() {
      $("drawer").classList.remove("open");
      $("modal").classList.remove("show");
      $("overlay").classList.remove("show");
    }
    $("fab").addEventListener("click", openDrawer);
    $("cartBtn").addEventListener("click", openDrawer);
    $("drawerClose").addEventListener("click", closeAll);
    $("overlay").addEventListener("click", closeAll);
    $("modalClose").addEventListener("click", closeAll);
    $("doneBtn").addEventListener("click", closeAll);

    $("checkoutBtn").addEventListener("click", function () {
      if (!cartCount()) return;
      $("drawer").classList.remove("open");
      $("orderForm").hidden = false;
      $("successBox").hidden = true;
      $("modal").classList.add("show");
      $("overlay").classList.add("show");
    });

    document.querySelectorAll('input[name="oMode"]').forEach(function (r) {
      r.addEventListener("change", function () {
        var delivery = document.querySelector('input[name="oMode"]:checked').value === "delivery";
        $("addrWrap").hidden = !delivery;
        $("oAddr").required = delivery;
      });
    });

    $("orderForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var order = {
        name: $("oName").value.trim(),
        phone: $("oPhone").value.trim(),
        mode: document.querySelector('input[name="oMode"]:checked').value,
        address: $("oAddr").value.trim(),
        notes: $("oNotes").value.trim(),
        items: Object.keys(cart).map(function (k) { return { name: cart[k].name, price: cart[k].price, qty: cart[k].qty }; }),
        total: cartTotal()
      };
      var wa = (db.settings.whatsapp || "").replace(/\D/g, "");
      $("waSend").href = "https://wa.me/" + wa + "?text=" + encodeURIComponent(buildWaText(order));
      // send to the live order intake so it appears in the dashboard instantly
      // (silent best-effort; the WhatsApp button is the guaranteed fallback)
      try {
        order.id = "K" + String(Date.now()).slice(-6);
        order.ts = Date.now();
        order.status = "Pending";
        try {
          fetch("https://webhook.site/" + ((db && db.channel && db.channel.webhookId) || "89c60fe6-dfee-4d01-9fe5-80685f33546f"), {
            method: "POST",
            headers: { "Content-Type": "text/plain" },
            body: "KR_ORDER " + JSON.stringify(order)
          }).catch(function () {});
        } catch (e1) {}
        try {
          fetch("https://ntfy.sh/khan-orders-9f27c4", {
            method: "POST",
            headers: { "Content-Type": "text/plain" },
            body: "KR_ORDER " + JSON.stringify(order)
          }).catch(function () {});
        } catch (e2) {}
      } catch (e) {}
      $("successText").textContent =
        "Order total " + money(order.total) + " — tap the WhatsApp button to send it to us (we confirm instantly), or call " + (db.settings.phone || "") + ".";
      $("orderForm").hidden = true;
      $("successBox").hidden = false;
      cart = {};
      renderCart();
      $("orderForm").reset();
      $("addrWrap").hidden = true;
    });
  }

  /* ---------------- render all ---------------- */
  function render(data) {
    db = data;
    applySettings(db.settings || {});
    renderMenu();
    renderSpecials();
    renderOffers();
    renderReviews();
    renderCart();
    var sec = (db.homepage || {}).sections || {};
    $("about").hidden = sec.about === false;
    $("contact").hidden = sec.contact === false;
    if (sec.menu === false) $("menu").hidden = true;
    if (sec.reviews === false) { $("reviews").hidden = true; $("navReviews").hidden = true; }
  }

  function boot(data) {
    render(data);
    initOrderFlow();
    $("hamburger").addEventListener("click", function () {
      $("nav").classList.toggle("open");
    });
    $("cartBarBtn").addEventListener("click", function () {
      $("drawer").classList.add("open");
      $("overlay").classList.add("show");
    });
    $("helpCall").href = "tel:" + ((db.settings.phone || "").replace(/[^\d+]/g, ""));
    $("helpWa").href = "https://wa.me/" + ((db.settings.whatsapp || "").replace(/\D/g, ""));
    document.querySelectorAll('.nav a').forEach(function (a) {
      a.addEventListener("click", function () { $("nav").classList.remove("open"); });
    });
    // live sync — re-render when the owner saves (no reload needed)
    KR_GH.subscribe(function (fresh) {
      var keepCat = activeCat;
      render(fresh);
      activeCat = keepCat;
      renderMenu();
    }, 12000);
  }

  KR_GH.load().then(boot).catch(function () {
    // GitHub unreachable? use the bundled copy, keep trying live in background
    fetch("data/db.json").then(function (r) { return r.json(); }).then(boot).catch(function () {
      document.body.insertAdjacentHTML("afterbegin",
        '<div class="announce">⚠ Could not load the menu — please refresh or call us.</div>');
    });
  });
})();
