/*
  The Paradise Juice Bar – owner admin app
  ---------------------------------------------------------------
  Talks to the Google Apps Script web app (shop.sheet.ordersUrl in menu.js).
  Every request is a POST with plain text JSON (no CORS pre-flight needed).
  After login the script gives a signed "token"; it is kept on this phone
  for 12 hours, so the owner can go to the site and back without logging in.
  The password itself is never stored on the phone.
*/
(function () {
  "use strict";

  var SHOP = (window.JUICE_BAR || {}).shop || {};
  var API = (SHOP.sheet || {}).ordersUrl || "";
  var STORE_KEY = "jb-admin-session";

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var num = function (v) { var n = Math.round(Number(String(v == null ? "" : v).replace(/[^0-9.]/g, ""))); return n > 0 ? n : 0; };
  var rs = function (n) { return "Rs. " + Math.round(n || 0).toLocaleString("en-US"); };
  var yes = function (v) { return /^(yes|y|true|1)$/i.test(String(v || "").trim()); };
  var icon = function (name, cls) { return '<svg class="i ' + (cls || "") + '"><use href="#i-' + name + '"/></svg>'; };
  var store = {
    get: function () { try { return JSON.parse(localStorage.getItem(STORE_KEY) || "null"); } catch (e) { return null; } },
    set: function (v) { try { localStorage.setItem(STORE_KEY, JSON.stringify(v)); } catch (e) {} },
    del: function () { try { localStorage.removeItem(STORE_KEY); } catch (e) {} }
  };

  /* ---------- State ---------- */
  var S = {
    token: null,
    data: null,          // {items, settings, photosReady}
    pending: {},         // row -> {name, set: {...}} : menu changes not saved yet
    cat: null,           // selected group in the Menu view
    editRow: null,
    temporary: false,
    loginPw: ""          // kept in memory only while the owner makes a new password
  };

  /* ---------- Talking to the Apps Script ---------- */
  function call(action, payload) {
    if (!API) return Promise.reject(new Error("The admin app is not connected yet (ordersUrl missing in menu.js)."));
    var body = Object.assign({ action: action, token: S.token }, payload || {});
    return fetch(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) })
      .catch(function () { throw new Error("No internet. Please check the connection and try again."); })
      .then(function (r) {
        if (!r.ok) throw new Error("The server did not answer (" + r.status + "). Please try again.");
        return r.json();
      })
      .then(function (res) {
        if (!res.ok && res.error === "session") { logout(true); throw new Error("Please log in again."); }
        if (!res.ok && res.error === "temporary") { showPassword(true); throw new Error(res.message); }
        if (res.data) S.data = res.data;
        return res;
      });
  }
  // Runs a request with the "Saving…" cover and shows the error in a toast
  function busy(text, promise) {
    $("busyText").textContent = text; $("busy").hidden = false;
    return promise.then(function (res) { $("busy").hidden = true; return res; }, function (err) {
      $("busy").hidden = true; toast(err.message || String(err), true); throw err;
    });
  }

  /* ---------- Views ---------- */
  var VIEWS = ["login", "password", "home", "menu", "add", "specials", "shop", "phone", "money", "reports"];
  function show(name) {
    VIEWS.forEach(function (v) { $("v-" + v).hidden = v !== name; });
    window.scrollTo(0, 0);
  }
  // The hash keeps the Android back button working: #menu -> back -> #home
  function go(name) { if (location.hash !== "#" + name) location.hash = name; else route(); }
  function route() {
    if (!S.token || !S.data) return;
    var name = (location.hash || "#home").slice(1);
    if (name === "password") return showPassword(false);
    if (VIEWS.indexOf(name) < 2) name = "home";
    var render = { home: renderHome, menu: renderMenu, add: renderAdd, specials: renderSpecials, shop: renderShop, phone: renderPhone, money: openMoney, reports: openReports }[name];
    show(name);
    if (render) render();
  }
  window.addEventListener("hashchange", function () { closeSheets(); route(); });

  /* ---------- Login ---------- */
  function boot() {
    var saved = store.get();
    if (saved && saved.token && Number(String(saved.token).split(".")[0]) > Date.now() + 60000) {
      S.token = saved.token;
      show("home"); $("busyText").textContent = "Loading…"; $("busy").hidden = false;
      call("load").then(function () { $("busy").hidden = true; route(); }, function (err) {
        $("busy").hidden = true;
        if (S.token) { toast(err.message, true); route(); }
      });
      return;
    }
    show("login");
  }

  $("loginForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var pw = $("loginPw").value;
    var err = $("loginErr");
    err.hidden = true;
    if (!pw) { err.textContent = "Please type your password."; err.hidden = false; return; }
    busy("Checking…", call("login", { password: pw })).then(function (res) {
      if (!res.ok) {
        err.textContent = res.error === "locked" ? "Too many wrong tries. Please wait " + res.minutes + " minutes."
          : res.error === "wrong" ? "Wrong password. " + res.triesLeft + (res.triesLeft === 1 ? " try" : " tries") + " left."
          : (res.message || "Could not log in.");
        err.hidden = false; return;
      }
      S.token = res.token; store.set({ token: res.token });
      $("loginPw").value = "";
      if (res.temporary) { S.loginPw = pw; showPassword(true); return; }
      go("home");
    }).catch(function () {});
  });

  function logout(silent) {
    S.token = null; S.data = null; S.pending = {}; store.del();
    closeSheets(); history.replaceState(null, "", location.pathname);
    show("login");
    if (!silent) toast("Logged out.");
  }
  $("logoutBtn").addEventListener("click", function () {
    if (Object.keys(S.pending).length && !window.confirm("You have changes that are not saved. Log out anyway?")) return;
    logout();
  });

  // Show / hide password
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-eye]");
    if (!b) return;
    var input = $(b.getAttribute("data-eye"));
    var showIt = input.type === "password";
    input.type = showIt ? "text" : "password";
    b.classList.toggle("on", showIt);
    b.setAttribute("aria-label", showIt ? "Hide password" : "Show password");
  });

  /* ---------- Password (first time + change) ---------- */
  var WEAK = /^(0123456789|123456789|12345678|1234567|123456|654321|password|qwerty|abc123|paradise)$/i;
  function showPassword(first) {
    S.temporary = first;
    $("pwTitle").textContent = first ? "Make your own password" : "Change password";
    $("pwLead").textContent = first ? "You logged in with a temporary password. Make your own now. Only you will know it." : "Only you will know it. Nova can't see it either.";
    $("pwCurrentField").hidden = first;
    $("pwBack").hidden = first;
    ["pwCurrent", "pwNew", "pwAgain"].forEach(function (id) { $(id).value = ""; });
    $("pwErr").hidden = true;
    checkRules();
    show("password");
  }
  function pwProblem(pw, again) {
    var shop = String((S.data && S.data.settings.whatsapp_number) || "").replace(/\D/g, "");
    var digits = pw.replace(/\D/g, "");
    return {
      len: pw.length >= 6 && pw.length <= 64,
      same: pw.length > 0 && pw === again,
      easy: pw.length > 0 && !WEAK.test(pw) && !/^(.)\1+$/.test(pw) && !(shop && digits.length >= 9 && shop.slice(-9) === digits.slice(-9))
    };
  }
  function checkRules() {
    var r = pwProblem($("pwNew").value, $("pwAgain").value);
    Array.prototype.forEach.call(document.querySelectorAll("#pwRules li"), function (li) { li.classList.toggle("ok", !!r[li.getAttribute("data-rule")]); });
    return r.len && r.same && r.easy;
  }
  $("pwNew").addEventListener("input", checkRules);
  $("pwAgain").addEventListener("input", checkRules);
  $("pwForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var err = $("pwErr"); err.hidden = true;
    if (!checkRules()) { err.textContent = "Please follow the 3 rules above."; err.hidden = false; return; }
    var current = S.temporary ? S.loginPw : $("pwCurrent").value;
    if (!current) { err.textContent = "Please type your current password."; err.hidden = false; return; }
    busy("Saving…", call("changePassword", { current: current, newPassword: $("pwNew").value })).then(function (res) {
      if (!res.ok) { err.textContent = res.message || "Could not save."; err.hidden = false; return; }
      S.token = res.token; store.set({ token: res.token }); S.loginPw = ""; S.temporary = false;
      ["pwCurrent", "pwNew", "pwAgain"].forEach(function (id) { $(id).value = ""; });
      toast("New password saved.");
      if (location.hash === "#home") route(); else go("home");
    }).catch(function () {});
  });

  /* ---------- Data helpers ---------- */
  function items() { return (S.data && S.data.items) || []; }
  function settings() { return (S.data && S.data.settings) || {}; }
  // An item as the owner sees it: the sheet values with the unsaved changes on top
  function view(it) {
    var p = S.pending[it.row];
    return p ? Object.assign({}, it, p.set) : it;
  }
  function cats() {
    var list = [];
    items().forEach(function (it) { if (list.indexOf(it.category) < 0) list.push(it.category); });
    return list;
  }
  function thumb(it, cls) {
    var style = 'style="--c1:' + esc(it.color_top || "#ffb3c6") + ";--c2:" + esc(it.color_bottom || "#e0457a") + '"';
    if (it.photo) return '<span class="thumb ' + (cls || "") + '" ' + style + '><img src="' + esc(it.photo) + '" alt="" loading="lazy" onerror="this.parentNode.classList.add(\'cup\');this.remove()"></span>';
    return '<span class="thumb cup ' + (cls || "") + '" ' + style + "></span>";
  }
  function setPending(it, key, value) {
    var p = S.pending[it.row] || (S.pending[it.row] = { name: it.name, set: {} });
    if (String(it[key] || "") === String(value)) delete p.set[key]; else p.set[key] = value;
    if (!Object.keys(p.set).length) delete S.pending[it.row];
  }
  function pendingCount() { return Object.keys(S.pending).length; }
  function updateSaveBars() {
    var n = pendingCount();
    ["menu", "sp"].forEach(function (k) {
      $(k + "SaveBar").hidden = !n;
      $(k + "Save").textContent = "Save " + n + (n === 1 ? " change" : " changes");
    });
  }
  function saveMenu() {
    var changes = Object.keys(S.pending).map(function (row) { return { row: Number(row), name: S.pending[row].name, set: S.pending[row].set }; });
    if (!changes.length) return;
    busy("Saving…", call("saveItems", { changes: changes })).then(function (res) {
      if (!res.ok) { toast(res.message || "Could not save.", true); if (res.error === "stale") { S.pending = {}; call("load").then(route); } return; }
      S.pending = {};
      toast("Saved. The website shows it in about 5 minutes.");
      route();
    }).catch(function () {});
  }
  $("menuSave").addEventListener("click", saveMenu);
  $("spSave").addEventListener("click", saveMenu);
  window.addEventListener("beforeunload", function (e) { if (pendingCount()) { e.preventDefault(); e.returnValue = ""; } });

  /* ---------- Home ---------- */
  function clock(t) {
    var m = /^(\d{1,2}):(\d{2})/.exec(String(t || ""));
    if (!m) return "";
    var h = Number(m[1]), ap = h >= 12 ? "PM" : "AM";
    return (h % 12 || 12) + ":" + m[2] + " " + ap;
  }
  function phoneNice(v) {
    var d = String(v || "").replace(/\D/g, "");
    if (/^94\d{9}$/.test(d)) d = "0" + d.slice(2);
    return /^0\d{9}$/.test(d) ? d.slice(0, 3) + " " + d.slice(3, 6) + " " + d.slice(6) : d;
  }
  function renderHome() {
    var h = new Date().getHours();
    $("hello").textContent = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
    var list = items(), groups = cats().length;
    $("tMenu").textContent = list.length + " drinks · " + groups + (groups === 1 ? " group" : " groups");
    var sp = list.filter(function (it) { return yes(view(it).special); }).length;
    $("tSpecials").textContent = sp ? sp + " on now" : "None on now";
    var s = settings();
    $("tShop").textContent = yes(s.closed_today) ? "Closed today" : clock(s.open_time) + " to " + clock(s.close_time);
    $("tPhone").textContent = phoneNice(s.whatsapp_number) || "Not set";
  }

  /* ---------- Menu ---------- */
  function renderMenu() {
    var groups = cats();
    if (!S.cat || groups.indexOf(S.cat) < 0) S.cat = groups[0] || null;
    $("catChips").innerHTML = groups.map(function (c) {
      return '<button type="button" class="chip" role="tab" data-cat="' + esc(c) + '" aria-selected="' + (c === S.cat) + '">' + esc(c) + "</button>";
    }).join("");
    var list = items().filter(function (it) { return it.category === S.cat; });
    $("itemList").innerHTML = list.length ? list.map(function (it) {
      var v = view(it), flags = [];
      if (S.pending[it.row]) flags.push('<span class="flag gold">Changed</span>');
      if (yes(v.special)) flags.push('<span class="flag pink">' + icon("star") + "Special</span>");
      if (yes(v.sold_out)) flags.push('<span class="flag red">Sold out</span>');
      if (/^(no|hide|hidden)$/i.test(v.show || "")) flags.push('<span class="flag red">Hidden</span>');
      var price = rs(num(v.price)) + (num(v.large_price) ? '<br><small>Large ' + rs(num(v.large_price)) + "</small>" : "");
      return '<button type="button" class="item' + (S.pending[it.row] ? " changed" : "") + (yes(v.sold_out) ? " out" : "") + '" data-edit="' + it.row + '">' +
        thumb(it) + "<span><b>" + esc(v.name) + "</b>" + (v.sinhala_name ? "<small>" + esc(v.sinhala_name) + "</small>" : "") +
        (flags.length ? '<span class="flags">' + flags.join("") + "</span>" : "") + '</span><span class="price">' + price + "</span></button>";
    }).join("") : '<p class="empty-note">No drinks in this group yet.</p>';
    updateSaveBars();
  }
  $("catChips").addEventListener("click", function (e) {
    var b = e.target.closest("[data-cat]");
    if (b) { S.cat = b.getAttribute("data-cat"); renderMenu(); }
  });
  $("itemList").addEventListener("click", function (e) {
    var b = e.target.closest("[data-edit]");
    if (b) openEdit(Number(b.getAttribute("data-edit")));
  });
  $("addOpen").addEventListener("click", function () { go("add"); });

  /* ---------- Edit a drink ---------- */
  function byRow(row) { return items().filter(function (it) { return it.row === row; })[0]; }
  var edit = null;   // working copy while the sheet is open
  function openEdit(row) {
    var it = byRow(row);
    if (!it) return;
    S.editRow = row;
    edit = Object.assign({}, view(it));
    $("eName").textContent = it.name;
    $("ePhoto").outerHTML = thumb(it, "big").replace('class="thumb', 'id="ePhoto" class="thumb');
    $("ePhotoDel").hidden = !it.photo;
    $("ePhotoBtn").innerHTML = icon("camera") + (it.photo ? "Change photo" : "Add photo");
    $("ePrice").value = num(edit.price) || "";
    $("eLarge").value = num(edit.large_price) || "";
    $("eSi").value = edit.sinhala_name || "";
    setYn("avail", yes(edit.sold_out) ? "no" : "yes");
    setYn("special", yes(edit.special) ? "yes" : "no");
    openSheet($("editSheet"));
  }
  function setYn(name, v) {
    Array.prototype.forEach.call(document.querySelectorAll('[data-yn="' + name + '"] button'), function (b) {
      var on = b.getAttribute("data-v") === v;
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", on);
    });
  }
  function getYn(name) { var b = document.querySelector('[data-yn="' + name + '"] button.on'); return b ? b.getAttribute("data-v") : ""; }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-yn] button");
    if (b) setYn(b.parentNode.getAttribute("data-yn"), b.getAttribute("data-v"));
  });
  $("eDone").addEventListener("click", function () {
    var it = byRow(S.editRow);
    if (!it) return closeSheets();
    var price = num($("ePrice").value), large = num($("eLarge").value);
    if (!price) { toast("Please type the price.", true); $("ePrice").focus(); return; }
    if (large && large <= price) { toast("The large price should be more than the regular price.", true); $("eLarge").focus(); return; }
    setPending(it, "price", String(price));
    setPending(it, "large_price", large ? String(large) : "");
    setPending(it, "sinhala_name", $("eSi").value.trim());
    setPending(it, "sold_out", getYn("avail") === "no" ? "yes" : "no");
    setPending(it, "special", getYn("special"));
    // compare yes/no values loosely (the sheet may say "Yes" or "no")
    var p = S.pending[it.row];
    if (p) ["sold_out", "special"].forEach(function (k) { if (k in p.set && yes(p.set[k]) === yes(it[k])) delete p.set[k]; });
    if (p && !Object.keys(p.set).length) delete S.pending[it.row];
    closeSheets();
    renderMenu();
  });
  $("eRemove").addEventListener("click", function () {
    var it = byRow(S.editRow);
    if (!it) return;
    confirmBox("Remove " + it.name + " from the menu?", "Only out of stock today? Choose \"Available: No\" instead.").then(function (ok) {
      if (!ok) return;
      closeSheets();
      busy("Removing…", call("removeItem", { row: it.row, name: it.name })).then(function (res) {
        if (!res.ok) return toast(res.message || "Could not remove.", true);
        delete S.pending[it.row];
        S.pending = {};   // row numbers moved: drop unsaved changes rather than risk the wrong row
        toast(it.name + " removed. A copy is kept in the Removed tab.");
        renderMenu();
      }).catch(function () {});
    });
  });

  /* ---------- Photos ---------- */
  var crop = { img: null, zoom: 1, x: 0, y: 0, row: null, name: "" };
  $("ePhotoBtn").addEventListener("click", function () {
    var it = byRow(S.editRow);
    if (!it) return;
    if (S.data && !S.data.photosReady) return toast("Photos are not set up yet. Ask Nova.", true);
    crop = { img: null, zoom: 1, x: 0, y: 0, row: it.row, name: it.name };
    $("cropName").textContent = it.name;
    $("cropZoom").value = 1; $("cropSave").disabled = true; $("cropInfo").textContent = "Take a photo or choose one from the gallery.";
    var ctx = $("cropCanvas").getContext("2d"); ctx.fillStyle = "#111"; ctx.fillRect(0, 0, 800, 800);
    closeSheets();
    $("cropView").hidden = false;
  });
  $("ePhotoDel").addEventListener("click", function () {
    var it = byRow(S.editRow);
    if (!it) return;
    confirmBox("Remove the photo of " + it.name + "?", "The drawn cup will show instead. You can add a new photo any time.").then(function (ok) {
      if (!ok) return;
      closeSheets();
      busy("Removing…", call("removePhoto", { row: it.row, name: it.name })).then(function (res) {
        if (!res.ok) return toast(res.message || "Could not remove.", true);
        toast("Photo removed. The website shows it in about 5 minutes.");
        renderMenu();
      }).catch(function () {});
    });
  });
  $("cropCancel").addEventListener("click", function () { $("cropView").hidden = true; });
  ["fileCam", "fileGal"].forEach(function (id) {
    $(id).addEventListener("change", function () {
      var f = this.files && this.files[0];
      this.value = "";
      if (!f) return;
      if (!/^image\//.test(f.type)) return toast("Please choose a photo.", true);
      var img = new Image(), url = URL.createObjectURL(f);
      img.onload = function () {
        URL.revokeObjectURL(url);
        crop.img = img; crop.zoom = 1; crop.x = 0; crop.y = 0; $("cropZoom").value = 1;
        $("cropInfo").textContent = "Photo: " + (f.size / 1048576).toFixed(1) + " MB. It is made small (800 × 800) before saving.";
        $("cropSave").disabled = false;
        drawCrop();
      };
      img.onerror = function () { toast("This photo could not be opened. Try another one.", true); };
      img.src = url;
    });
  });
  // Draws the photo so it always covers the square; x/y move it, zoom makes it bigger
  function drawCrop() {
    var c = $("cropCanvas"), ctx = c.getContext("2d"), img = crop.img;
    if (!img) return;
    var base = Math.max(800 / img.naturalWidth, 800 / img.naturalHeight), s = base * crop.zoom;
    var w = img.naturalWidth * s, h = img.naturalHeight * s;
    var maxX = (w - 800) / 2, maxY = (h - 800) / 2;
    crop.x = Math.max(-maxX, Math.min(maxX, crop.x));
    crop.y = Math.max(-maxY, Math.min(maxY, crop.y));
    ctx.fillStyle = "#111"; ctx.fillRect(0, 0, 800, 800);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, (800 - w) / 2 + crop.x, (800 - h) / 2 + crop.y, w, h);
  }
  $("cropZoom").addEventListener("input", function () { crop.zoom = Number(this.value); drawCrop(); });
  (function () {
    var box = $("cropBox"), start = null;
    box.addEventListener("pointerdown", function (e) { if (!crop.img) return; start = { x: e.clientX, y: e.clientY, cx: crop.x, cy: crop.y }; box.setPointerCapture(e.pointerId); });
    box.addEventListener("pointermove", function (e) {
      if (!start) return;
      var k = 800 / box.clientWidth;   // screen pixels -> canvas pixels
      crop.x = start.cx + (e.clientX - start.x) * k; crop.y = start.cy + (e.clientY - start.y) * k;
      drawCrop();
    });
    ["pointerup", "pointercancel"].forEach(function (t) { box.addEventListener(t, function () { start = null; }); });
  })();
  $("cropSave").addEventListener("click", function () {
    if (!crop.img) return;
    var c = $("cropCanvas"), q = 0.82, data = c.toDataURL("image/jpeg", q);
    while (data.length > 400000 && q > 0.5) { q -= 0.08; data = c.toDataURL("image/jpeg", q); }   // keep it under ~300 KB
    busy("Saving photo…", call("uploadPhoto", { row: crop.row, name: crop.name, photo: data })).then(function (res) {
      if (!res.ok) return toast(res.message || "Could not save the photo.", true);
      $("cropView").hidden = true;
      toast("Photo saved. The website shows it in about 5 minutes.");
      renderMenu();
    }).catch(function () {});
  });

  /* ---------- Add a drink ---------- */
  var addCat = null;
  function renderAdd() {
    var groups = cats();
    if (!addCat || (addCat !== "+new" && groups.indexOf(addCat) < 0)) addCat = S.cat || groups[0] || "+new";
    $("addCats").innerHTML = groups.map(function (c) {
      return '<button type="button" class="chip" data-addcat="' + esc(c) + '" aria-pressed="' + (c === addCat) + '">' + esc(c) + "</button>";
    }).join("") + '<button type="button" class="chip" data-addcat="+new" aria-pressed="' + (addCat === "+new") + '">' + icon("plus") + "New group</button>";
    $("newCatField").hidden = addCat !== "+new";
    $("addErr").hidden = true;
  }
  $("addCats").addEventListener("click", function (e) {
    var b = e.target.closest("[data-addcat]");
    if (b) { addCat = b.getAttribute("data-addcat"); renderAdd(); if (addCat === "+new") $("addNewCat").focus(); }
  });
  $("addForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var err = $("addErr"); err.hidden = true;
    var category = addCat === "+new" ? $("addNewCat").value.trim() : addCat;
    var item = {
      category: category, name: $("addName").value.trim(), sinhala_name: $("addSi").value.trim(),
      price: num($("addPrice").value), large_price: num($("addLarge").value), description: $("addDesc").value.trim()
    };
    var catSi = items().filter(function (it) { return it.category === category && it.category_sinhala; })[0];
    if (catSi) item.category_sinhala = catSi.category_sinhala;
    var problem = !category ? "Please pick a group or type a new group name." : !item.name ? "Please type the drink name." :
      !item.price ? "Please type the price." : item.large_price && item.large_price <= item.price ? "The large price should be more than the regular price." : "";
    if (problem) { err.textContent = problem; err.hidden = false; return; }
    if (pendingCount() && !window.confirm("Your unsaved menu changes will be cleared when the new drink is added. Continue?")) return;
    busy("Adding…", call("addItem", { item: item })).then(function (res) {
      if (!res.ok) { err.textContent = res.message || "Could not add."; err.hidden = false; return; }
      S.pending = {};   // rows below the new drink moved down
      ["addName", "addSi", "addPrice", "addLarge", "addDesc", "addNewCat"].forEach(function (id) { $(id).value = ""; });
      S.cat = category;
      toast(item.name + " added. The website shows it in about 5 minutes.");
      go("menu");
      setTimeout(function () { openEdit(res.row); }, 150);
    }).catch(function () {});
  });

  /* ---------- Specials ---------- */
  function renderSpecials() {
    var list = items().filter(function (it) { return !yes(view(it).sold_out); });
    list.sort(function (a, b) { return (yes(view(b).special) ? 1 : 0) - (yes(view(a).special) ? 1 : 0); });
    $("specialList").innerHTML = list.map(function (it) {
      var v = view(it);
      return '<label class="switch-row sp">' + thumb(it) + "<span><b>" + esc(v.name) + "</b><small>" + esc(it.category) + " · " + rs(num(v.price)) + "</small></span>" +
        '<input type="checkbox" class="sw" data-sp="' + it.row + '"' + (yes(v.special) ? " checked" : "") + ' aria-label="' + esc(v.name) + ' is a special"></label>';
    }).join("") || '<p class="empty-note">No drinks are available right now.</p>';
    updateSaveBars();
  }
  $("specialList").addEventListener("change", function (e) {
    var row = Number(e.target.getAttribute("data-sp"));
    var it = byRow(row);
    if (!it) return;
    setPending(it, "special", e.target.checked ? "yes" : "no");
    var p = S.pending[it.row];
    if (p && "special" in p.set && yes(p.set.special) === yes(it.special)) { delete p.set.special; if (!Object.keys(p.set).length) delete S.pending[it.row]; }
    updateSaveBars();
  });

  /* ---------- Shop & hours ---------- */
  var closedDates = [];
  function today() { return ymd(new Date()); }
  function ymd(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function parseDay(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null; }
  function niceDay(s, long) {
    var d = parseDay(s);
    return d ? d.toLocaleDateString("en-GB", long ? { weekday: "long", day: "numeric", month: "long", year: "numeric" } : { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : s;
  }
  function time24(v) {
    var m = /^(\d{1,2})[:.](\d{2})/.exec(String(v || "").trim());
    if (!m) return "";
    var h = Number(m[1]) % 24;
    if (/p\.?m/i.test(v) && h < 12) h += 12;
    if (/a\.?m/i.test(v) && h === 12) h = 0;
    return ("0" + h).slice(-2) + ":" + m[2];
  }
  function renderShop() {
    var s = settings();
    $("sOpen").value = time24(s.open_time) || "08:00";
    $("sClose").value = time24(s.close_time) || "20:00";
    $("sClosedToday").checked = yes(s.closed_today);
    closedDates = String(s.closed_dates || "").split(",").map(function (d) { return d.trim(); }).filter(function (d) { return d && d >= today(); });
    $("sDate").min = today(); $("sDate").value = "";
    $("sNotice").value = s.notice || ""; $("sFacebook").value = s.facebook || ""; $("sInstagram").value = s.instagram || "";
    $("shopErr").hidden = true;
    renderDates();
  }
  function renderDates() {
    closedDates.sort();
    $("sDates").innerHTML = closedDates.length ? closedDates.map(function (d) {
      return '<span class="date-chip">' + esc(niceDay(d)) + '<button type="button" data-deldate="' + d + '" aria-label="Remove ' + esc(niceDay(d)) + '">' + icon("x") + "</button></span>";
    }).join("") : '<span class="muted small">No closed days added.</span>';
  }
  $("sDateAdd").addEventListener("click", function () {
    var d = $("sDate").value;
    if (!d) return toast("Pick a day first.", true);
    if (d < today()) return toast("Pick today or a later day.", true);
    if (closedDates.indexOf(d) < 0) closedDates.push(d);
    $("sDate").value = "";
    renderDates();
  });
  $("sDates").addEventListener("click", function (e) {
    var b = e.target.closest("[data-deldate]");
    if (b) { closedDates = closedDates.filter(function (d) { return d !== b.getAttribute("data-deldate"); }); renderDates(); }
  });
  $("shopForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var err = $("shopErr"); err.hidden = true;
    var o = $("sOpen").value, c = $("sClose").value;
    var bad = !o || !c ? "Please pick both times." : o >= c ? "Closing time must be after the opening time." : "";
    ["sFacebook", "sInstagram"].forEach(function (id) { var v = $(id).value.trim(); if (v && !/^https:\/\//i.test(v)) bad = "Links must start with https://"; });
    if (bad) { err.textContent = bad; err.hidden = false; return; }
    busy("Saving…", call("saveSettings", { settings: {
      open_time: o, close_time: c, closed_today: $("sClosedToday").checked ? "yes" : "no", closed_dates: closedDates.join(", "),
      notice: $("sNotice").value.trim(), facebook: $("sFacebook").value.trim(), instagram: $("sInstagram").value.trim()
    } })).then(function (res) {
      if (!res.ok) { err.textContent = res.message || "Could not save."; err.hidden = false; return; }
      toast("Saved. The website shows it in about 5 minutes.");
      go("home");
    }).catch(function () {});
  });

  /* ---------- Order phone ---------- */
  function intl(v) {
    var d = String(v || "").replace(/\D/g, "");
    if (/^0\d{9}$/.test(d)) d = "94" + d.slice(1);
    return /^94\d{9}$/.test(d) ? d : "";
  }
  function renderPhone() {
    $("pNumber").value = phoneNice(settings().whatsapp_number).replace(/\s/g, "");
    $("phoneErr").hidden = true;
    updatePhonePreview();
  }
  function updatePhonePreview() {
    var i = intl($("pNumber").value);
    $("pPreviewTo").textContent = "To: " + (i ? "+" + i.slice(0, 2) + " " + i.slice(2, 4) + " " + i.slice(4, 7) + " " + i.slice(7) : "?");
    $("pTest").href = i ? "https://wa.me/" + i + "?text=" + encodeURIComponent("Test message from the Paradise admin app") : "#";
  }
  $("pNumber").addEventListener("input", updatePhonePreview);
  $("phoneForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var err = $("phoneErr"); err.hidden = true;
    if (!intl($("pNumber").value)) { err.textContent = "The number must look like 0712345678."; err.hidden = false; return; }
    busy("Saving…", call("saveSettings", { settings: { whatsapp_number: $("pNumber").value } })).then(function (res) {
      if (!res.ok) { err.textContent = res.message || "Could not save."; err.hidden = false; return; }
      toast("Saved. New orders go to this number in about 5 minutes.");
      go("home");
    }).catch(function () {});
  });

  /* =================== MONEY =================== */
  var DEFAULT_CATS = {
    in: ["Sales", "Other income"],
    ex: ["Fruits", "Milk & dairy", "Sugar & syrups", "Cups & straws", "Gas", "Electricity", "Water", "Rent", "Salary", "Transport", "Other"]
  };
  var M = { day: null, entries: [], categories: [], orders: {}, editing: null, type: "in", cat: "" };
  function shiftDay(s, n) { var d = parseDay(s); d.setDate(d.getDate() + n); return ymd(d); }
  function catList(type) {
    var own = M.categories.filter(function (c) { return c.type === type; }).map(function (c) { return c.name; });
    return DEFAULT_CATS[type].concat(own.filter(function (n) { return DEFAULT_CATS[type].indexOf(n) < 0; }));
  }

  function openMoney() {
    if (!M.day) M.day = today();
    loadDay();
  }
  function loadDay() {
    $("dayLabel").textContent = M.day === today() ? "Today" : niceDay(M.day);
    $("dayInput").value = M.day; $("dayInput").max = today();
    $("dayNext").disabled = M.day >= today();
    $("entryList").innerHTML = '<p class="empty-note">Loading…</p>';
    $("dayKpi").innerHTML = ""; $("dayOrders").hidden = true;
    var day = M.day;
    call("moneyLoad", { from: day, to: day }).then(function (res) {
      if (day !== M.day) return;
      if (!res.ok) throw new Error(res.message || "Could not load.");
      M.entries = res.entries; M.categories = res.categories; M.orders = res.orders || {};
      renderDay();
    }).catch(function (err) { $("entryList").innerHTML = '<p class="empty-note">' + esc(err.message) + "</p>"; });
  }
  function totals(list) {
    var t = { in: 0, ex: 0 };
    list.forEach(function (e) { t[e.type === "in" ? "in" : "ex"] += e.amount; });
    t.profit = t.in - t.ex;
    return t;
  }
  function kpiHtml(t) {
    return '<div><small><span class="dot in"></span>Income</small><b>' + rs(t.in) + '</b></div><div><small><span class="dot ex"></span>Expenses</small><b>' + rs(t.ex) +
      "</b></div><div><small>Profit</small><b>" + (t.profit < 0 ? "− " : "") + rs(Math.abs(t.profit)) + "</b></div>";
  }
  function renderDay() {
    var list = M.entries.slice().sort(function (a, b) { return a.time < b.time ? 1 : -1; });
    $("dayKpi").innerHTML = kpiHtml(totals(list));
    var o = M.orders[M.day];
    $("dayOrders").hidden = !o;
    if (o) $("dayOrders").innerHTML = "Website orders (a guide only, not added above): <b>" + o.count + "</b> · <b>" + rs(o.total) + "</b>";
    $("entryList").innerHTML = list.length ? list.map(function (e) {
      return '<button type="button" class="entry" data-entry="' + esc(e.id) + '"><span><b>' + esc(e.category) + "</b><small>" + esc(e.time) +
        (e.note ? " · " + esc(e.note) : "") + '</small></span><span class="a"><span class="dot ' + (e.type === "in" ? "in" : "ex") + '"></span>' +
        (e.type === "in" ? "+ " : "− ") + rs(e.amount) + "</span></button>";
    }).join("") : '<p class="empty-note">Nothing added for this day yet. Use the Income and Expense buttons below.</p>';
  }
  $("dayPrev").addEventListener("click", function () { M.day = shiftDay(M.day, -1); loadDay(); });
  $("dayNext").addEventListener("click", function () { if (M.day < today()) { M.day = shiftDay(M.day, 1); loadDay(); } });
  $("dayInput").addEventListener("change", function () { if (this.value && this.value <= today()) { M.day = this.value; loadDay(); } });

  function openEntry(type, entry) {
    M.editing = entry || null;
    M.type = entry ? entry.type : type;
    M.cat = entry ? entry.category : catList(M.type)[0];
    $("enTitle").textContent = (entry ? "Edit " : "") + (M.type === "in" ? "Income" : "Expense") + " · " + (M.day === today() ? "today" : niceDay(M.day));
    $("enAmount").value = entry ? entry.amount : "";
    $("enNote").value = entry ? entry.note || "" : "";
    $("enDelete").hidden = !entry;
    $("enErr").hidden = true; $("enNewCatField").hidden = true;
    renderEntryCats();
    openSheet($("entrySheet"));
    setTimeout(function () { $("enAmount").focus(); }, 250);
  }
  function renderEntryCats() {
    var list = catList(M.type);
    if (M.cat && list.indexOf(M.cat) < 0) list.push(M.cat);
    $("enCats").innerHTML = list.map(function (c) {
      return '<button type="button" class="chip" data-encat="' + esc(c) + '" aria-pressed="' + (c === M.cat) + '">' + esc(c) + "</button>";
    }).join("") + '<button type="button" class="chip" data-encat="+new">' + icon("plus") + "New</button>";
  }
  $("enCats").addEventListener("click", function (e) {
    var b = e.target.closest("[data-encat]");
    if (!b) return;
    var c = b.getAttribute("data-encat");
    if (c === "+new") { $("enNewCatField").hidden = false; $("enNewCat").focus(); return; }
    M.cat = c; renderEntryCats();
  });
  $("enNewCatAdd").addEventListener("click", function () {
    var name = $("enNewCat").value.trim();
    if (!name) return;
    call("moneyCategory", { type: M.type, name: name }).then(function (res) { if (res.ok) M.categories = res.categories; renderEntryCats(); }).catch(function () {});
    M.categories.push({ type: M.type, name: name });
    M.cat = name; $("enNewCat").value = ""; $("enNewCatField").hidden = true;
    renderEntryCats();
  });
  $("enSave").addEventListener("click", function () {
    var amount = num($("enAmount").value), err = $("enErr");
    err.hidden = true;
    if (!amount) { err.textContent = "Please type the amount."; err.hidden = false; return; }
    if (!M.cat) { err.textContent = "Please pick what it is for."; err.hidden = false; return; }
    var now = new Date();
    var entry = {
      id: M.editing ? M.editing.id : Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      date: M.day, time: M.editing ? M.editing.time : ("0" + now.getHours()).slice(-2) + ":" + ("0" + now.getMinutes()).slice(-2),
      type: M.type, category: M.cat, amount: amount, note: $("enNote").value.trim()
    };
    busy("Saving…", call("moneySave", { entry: entry })).then(function (res) {
      if (!res.ok) { err.textContent = res.message || "Could not save."; err.hidden = false; return; }
      M.entries = M.entries.filter(function (e) { return e.id !== entry.id; }).concat([entry]);
      closeSheets(); renderDay();
      toast((entry.type === "in" ? "Income" : "Expense") + " saved.");
    }).catch(function () {});
  });
  $("enDelete").addEventListener("click", function () {
    var e = M.editing;
    if (!e) return;
    confirmBox("Delete " + e.category + " " + rs(e.amount) + "?", "This line is removed from the money sheet.").then(function (ok) {
      if (!ok) return;
      busy("Deleting…", call("moneyDelete", { id: e.id })).then(function () {
        M.entries = M.entries.filter(function (x) { return x.id !== e.id; });
        closeSheets(); renderDay(); toast("Deleted.");
      }).catch(function () {});
    });
  });
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("[data-add]");
    if (a) return openEntry(a.getAttribute("data-add"));
    var b = e.target.closest && e.target.closest("[data-entry]");
    if (b) { var en = M.entries.filter(function (x) { return x.id === b.getAttribute("data-entry"); })[0]; if (en) openEntry(en.type, en); }
  });

  /* ---------- Reports: this week / month / year, with a bar chart ---------- */
  var R = { range: "month", offset: 0, data: null, report: "" };
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function period() {
    var now = new Date(), from, to, cols = [];
    if (R.range === "week") {
      var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) + R.offset * 7);
      from = ymd(d);
      for (var i = 0; i < 7; i++) { var x = new Date(d); x.setDate(d.getDate() + i); cols.push({ key: ymd(x), label: x.toLocaleDateString("en-GB", { weekday: "short" }).slice(0, 2), long: niceDay(ymd(x)) }); }
      to = cols[6].key;
      var a = parseDay(from), z = parseDay(to);
      return { from: from, to: to, cols: cols, by: "day", title: a.getDate() + (a.getMonth() !== z.getMonth() ? " " + MONTHS[a.getMonth()] : "") + " – " + z.getDate() + " " + MONTHS[z.getMonth()] + " " + z.getFullYear() };
    }
    if (R.range === "month") {
      var m = new Date(now.getFullYear(), now.getMonth() + R.offset, 1);
      var days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
      for (var j = 1; j <= days; j++) { var y = new Date(m.getFullYear(), m.getMonth(), j); cols.push({ key: ymd(y), label: j === 1 || j % 10 === 0 ? String(j) : "", long: niceDay(ymd(y)) }); }
      return { from: cols[0].key, to: cols[days - 1].key, cols: cols, by: "day", title: m.toLocaleDateString("en-GB", { month: "long", year: "numeric" }) };
    }
    var yr = now.getFullYear() + R.offset;
    for (var k = 0; k < 12; k++) cols.push({ key: yr + "-" + ("0" + (k + 1)).slice(-2), label: MONTHS[k].charAt(0), long: MONTHS[k] + " " + yr });
    return { from: yr + "-01-01", to: yr + "-12-31", cols: cols, by: "month", title: String(yr) };
  }
  function openReports() { renderRangeChips(); loadReport(); }
  function renderRangeChips() {
    Array.prototype.forEach.call(document.querySelectorAll("#rRange [data-range]"), function (b) {
      b.setAttribute("aria-selected", b.getAttribute("data-range") === R.range);
      b.textContent = { week: "Week", month: "Month", year: "Year" }[b.getAttribute("data-range")];
    });
  }
  $("rRange").addEventListener("click", function (e) {
    var b = e.target.closest("[data-range]");
    if (!b) return;
    R.range = b.getAttribute("data-range"); R.offset = 0; renderRangeChips(); loadReport();
  });
  $("rPrev").addEventListener("click", function () { R.offset--; loadReport(); });
  $("rNext").addEventListener("click", function () { if (R.offset < 0) { R.offset++; loadReport(); } });
  function loadReport() {
    var p = period();
    $("rLabel").textContent = p.title;
    $("rNext").disabled = R.offset >= 0;
    $("rBody").innerHTML = '<p class="empty-note">Loading…</p>';
    var stamp = p.from + p.to;
    R.stamp = stamp;
    call("moneyLoad", { from: p.from, to: p.to }).then(function (res) {
      if (R.stamp !== stamp) return;
      if (!res.ok) throw new Error(res.message || "Could not load.");
      renderReport(p, res);
    }).catch(function (err) { $("rBody").innerHTML = '<p class="empty-note">' + esc(err.message) + "</p>"; });
  }
  function renderReport(p, res) {
    var t = totals(res.entries);
    var per = {};
    p.cols.forEach(function (c) { per[c.key] = { in: 0, ex: 0 }; });
    res.entries.forEach(function (e) {
      var k = p.by === "month" ? e.date.slice(0, 7) : e.date;
      if (per[k]) per[k][e.type === "in" ? "in" : "ex"] += e.amount;
    });
    var max = 0;
    p.cols.forEach(function (c) { max = Math.max(max, per[c.key].in, per[c.key].ex); });
    var h = '<div class="kpi">' + kpiHtml(t) + "</div>";

    if (res.entries.length) {
      h += '<div class="chart" role="img" aria-label="Income and expenses for ' + esc(p.title) + '"><div class="legend"><span><span class="dot in"></span>Income</span><span><span class="dot ex"></span>Expenses</span></div>' +
        '<div class="plot">' + p.cols.map(function (c) {
          var v = per[c.key], hi = max ? v.in / max * 100 : 0, he = max ? v.ex / max * 100 : 0;
          return '<button type="button" class="col" data-tip="' + esc(c.long) + "|" + v.in + "|" + v.ex + '" aria-label="' + esc(c.long) + ": income " + rs(v.in) + ", expenses " + rs(v.ex) + '">' +
            '<i class="in" style="height:' + hi + '%"></i><i class="ex" style="height:' + he + '%"></i></button>';
        }).join("") + '</div><div class="axis">' + p.cols.map(function (c) { return "<span>" + esc(c.label) + "</span>"; }).join("") + "</div>" +
        '<div class="tip" id="rTip">Tap a bar to see the numbers.</div></div>';
    } else {
      h += '<p class="empty-note">Nothing added in this period.</p>';
    }

    var inMap = {}, exMap = {};
    res.entries.forEach(function (e) { var m = e.type === "in" ? inMap : exMap; m[e.category] = (m[e.category] || 0) + e.amount; });
    function bars(map, cls) {
      var list = Object.keys(map).map(function (k) { return [k, map[k]]; }).sort(function (a, b) { return b[1] - a[1]; });
      var top = list.length ? list[0][1] : 1;
      return '<div class="cat-bars">' + list.map(function (x) {
        return '<div><div class="t"><span>' + esc(x[0]) + "</span><span>" + rs(x[1]) + '</span></div><div class="tr"><i style="width:' + (x[1] / top * 100) + "%;background:var(--" + cls + ')"></i></div></div>';
      }).join("") + "</div>";
    }
    if (Object.keys(inMap).length) h += '<div class="rsec">Income</div>' + bars(inMap, "in");
    if (Object.keys(exMap).length) h += '<div class="rsec">Expenses</div>' + bars(exMap, "ex");

    var oc = 0, ot = 0;
    Object.keys(res.orders || {}).forEach(function (d) { oc += res.orders[d].count; ot += res.orders[d].total; });
    if (oc) h += '<div class="guide">Website orders in this period (a guide only): <b>' + oc + "</b> · <b>" + rs(ot) + "</b></div>";
    $("rBody").innerHTML = h;

    R.report = "The Paradise Juice Bar\n" + p.title + "\n\nIncome: " + rs(t.in) + "\nExpenses: " + rs(t.ex) + "\nProfit: " + (t.profit < 0 ? "- " : "") + rs(Math.abs(t.profit)) +
      (Object.keys(exMap).length ? "\n\nExpenses:\n" + Object.keys(exMap).sort(function (a, b) { return exMap[b] - exMap[a]; }).map(function (k) { return "- " + k + ": " + rs(exMap[k]); }).join("\n") : "");
  }
  $("rBody").addEventListener("click", function (e) {
    var b = e.target.closest("[data-tip]");
    if (!b) return;
    Array.prototype.forEach.call(document.querySelectorAll(".plot .col.sel"), function (x) { x.classList.remove("sel"); });
    b.classList.add("sel");
    var p = b.getAttribute("data-tip").split("|");
    $("rTip").innerHTML = "<b>" + esc(p[0]) + "</b> · Income <b>" + rs(Number(p[1])) + "</b> · Expenses <b>" + rs(Number(p[2])) + "</b>";
  });
  $("rShare").addEventListener("click", function () {
    if (R.report) window.open("https://wa.me/?text=" + encodeURIComponent(R.report), "_blank");
  });

  /* ---------- Sheets, confirm, toast ---------- */
  function openSheet(el) { $("dim").hidden = false; el.hidden = false; }
  function closeSheets() {
    ["editSheet", "entrySheet"].forEach(function (id) { $(id).hidden = true; });
    $("dim").hidden = true;
  }
  $("dim").addEventListener("click", function () { if ($("confirm").hidden) closeSheets(); });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (!$("confirm").hidden) $("cfNo").click(); else if (!$("cropView").hidden) $("cropView").hidden = true; else closeSheets();
  });
  var confirmResolve = null;
  function confirmBox(title, text) {
    $("cfTitle").textContent = title; $("cfText").textContent = text;
    $("confirm").hidden = false; $("dim").hidden = false;
    $("cfNo").focus();
    return new Promise(function (resolve) { confirmResolve = resolve; });
  }
  function answer(ok) {
    $("confirm").hidden = true;
    if ($("editSheet").hidden && $("entrySheet").hidden) $("dim").hidden = true;
    if (confirmResolve) { confirmResolve(ok); confirmResolve = null; }
  }
  $("cfYes").addEventListener("click", function () { answer(true); });
  $("cfNo").addEventListener("click", function () { answer(false); });

  var toastTimer;
  function toast(msg, bad) {
    var t = $("toast");
    t.textContent = msg; t.classList.toggle("bad", !!bad); t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove("show"); }, bad ? 4500 : 3000);
  }

  document.addEventListener("click", function (e) {
    var g = e.target.closest && e.target.closest("[data-go]");
    if (g) go(g.getAttribute("data-go"));
  });

  // Service worker: lets Android install this page as an app (no offline caching of data)
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("admin-sw.js", { scope: "./admin" }).catch(function () {});

  boot();
})();
