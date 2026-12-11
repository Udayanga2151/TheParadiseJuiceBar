/*
  The Paradise Juice Bar - Google Apps Script backend
  ---------------------------------------------------------------
  One script, bound to the menu Google Sheet, does three jobs:

  1. Website orders: the menu site POSTs {table, items, total};
     a row goes to the "Orders" tab (same as before).
  2. Owner admin app (admin.html / Android app): login, menu,
     specials, photos, shop hours, closed dates, order phone.
  3. Money: daily income / expenses in a SEPARATE PRIVATE sheet
     ("Paradise Juice Bar - Money (private)") that only the script
     owner can open.

  Secrets are NEVER written in the sheet (the sheet is published):
  they live in Apps Script -> Project Settings -> Script properties.
    PW_HASH, PW_SALT  salted + hashed owner password (never the password itself)
    PW_TEMP           "yes" while the owner still uses Nova's temporary password
    PW_VER            changes with every new password (old logins stop working)
    SECRET            random key that signs login sessions
    GITHUB_TOKEN      fine-grained token, Contents: Read and write, this repo only
    GITHUB_REPO       Udayanga2151/TheParadiseJuiceBar
    MONEY_SHEET_ID    made automatically

  Setup steps: apps-script/SETUP.md
*/

const TZ = "Asia/Colombo";
const MENU_TAB = "Menu", SETTINGS_TAB = "Settings", ORDERS_TAB = "Orders", REMOVED_TAB = "Removed";
const MAX_FAILS = 5;            // wrong passwords in a row ...
const LOCK_MINUTES = 15;        // ... lock the login for this long
const SESSION_HOURS = 12;       // a login stays valid this long
const HASH_ROUNDS = 1000;       // SHA-256 rounds: makes guessing a stolen hash slow
const MAX_PHOTO_BYTES = 1.5 * 1024 * 1024;

const props = () => PropertiesService.getScriptProperties();

/* =============================================================
   ONE-TIME SETUP (run from the editor: choose "setup" -> Run)
   ============================================================= */
function setup() {
  const p = props();
  if (!p.getProperty("SECRET")) p.setProperty("SECRET", randomText(48));
  ensureSetting("Closed Dates", "", "Days the shop is closed, e.g. 2026-12-25, 2027-01-01 (set from the admin app)");
  if (!tabOrNull(ORDERS_TAB)) tab(ORDERS_TAB).appendRow(["Date", "Time", "Table", "Items", "Total"]);
  const book = moneyBook();
  if (!p.getProperty("PW_HASH")) {
    const temp = tempPassword();
    savePassword(temp, true);
    Logger.log("Temporary owner password: " + temp + "   (give it to the owner; they must change it at first login)");
  } else {
    Logger.log("A password is already set. To make a new temporary one, run resetPassword.");
  }
  Logger.log("Private money sheet: " + book.getUrl());
}

// Owner forgot the password: run this, give the new temporary password to the owner.
function resetPassword() {
  const temp = tempPassword();
  savePassword(temp, true);
  props().deleteProperty("FAILS");
  props().deleteProperty("LOCK_UNTIL");
  Logger.log("New temporary owner password: " + temp);
}

/* =============================================================
   WEB ENTRY POINTS
   ============================================================= */
function doGet() {
  return json({ ok: true, service: "The Paradise Juice Bar" });
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return json({ ok: false, error: "bad request" }); }

  // 1. Website order (the menu site sends no "action")
  if (!req.action || req.action === "order") return saveOrder(req);

  // 2. Login
  if (req.action === "login") return json(login(req.password));

  // 3. Everything else needs a valid login session
  if (!checkToken(req.token)) return json({ ok: false, error: "session", message: "Please log in again." });
  const temporary = props().getProperty("PW_TEMP") === "yes";
  if (temporary && req.action !== "changePassword") return json({ ok: false, error: "temporary", message: "Please make your own password first." });

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    switch (req.action) {
      case "load": return json({ ok: true, data: readAll() });
      case "changePassword": return json(changePassword(req.current, req.newPassword));
      case "saveItems": return json(withData(saveItems(req.changes)));
      case "addItem": return json(withData(addItem(req.item || {})));
      case "removeItem": return json(withData(removeItem(req.row, req.name)));
      case "saveSettings": return json(withData(saveSettings(req.settings || {})));
      case "uploadPhoto": return json(withData(uploadPhoto(req)));
      case "removePhoto": return json(withData(setPhoto(req.row, req.name, "")));
      case "moneyLoad": return json(moneyLoad(req.from, req.to));
      case "moneySave": return json(moneySave(req.entry || {}));
      case "moneyDelete": return json(moneyDelete(req.id));
      case "moneyCategory": return json(moneyCategory(req.type, req.name));
      default: return json({ ok: false, error: "unknown action" });
    }
  } catch (err) {
    return json({ ok: false, error: "server", message: String(err.message || err).slice(0, 200) });
  } finally {
    lock.releaseLock();
  }
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function withData(r) { if (r.ok) r.data = readAll(); return r; }

/* =============================================================
   1. WEBSITE ORDERS (unchanged behaviour)
   ============================================================= */
function saveOrder(d) {
  const now = new Date();
  const clean = (v, n) => String(v == null ? "" : v).replace(/[\r\n\t]+/g, " ").slice(0, n);
  tab(ORDERS_TAB).appendRow([
    Utilities.formatDate(now, TZ, "yyyy-MM-dd"),
    Utilities.formatDate(now, TZ, "HH:mm"),
    clean(d.table, 40), clean(d.items, 1000), Number(d.total) || 0,
  ]);
  return ContentService.createTextOutput("ok");
}

/* =============================================================
   PASSWORD + LOGIN SESSIONS
   The password is never stored. We store salt + hash:
     hash = SHA-256 repeated HASH_ROUNDS times over (salt + password)
   A login returns a signed token "expiry.signature" (HMAC-SHA256 with SECRET).
   Changing the password changes PW_VER, so every old token stops working.
   ============================================================= */
function hashPassword(password, salt) {
  let d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ":" + password, Utilities.Charset.UTF_8);
  for (let i = 1; i < HASH_ROUNDS; i++) d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, d);
  return Utilities.base64Encode(d);
}

function savePassword(password, temporary) {
  const salt = randomText(24);
  props().setProperties({
    PW_SALT: salt,
    PW_HASH: hashPassword(password, salt),
    PW_TEMP: temporary ? "yes" : "no",
    PW_VER: randomText(8),
  });
}

function login(password) {
  const p = props();
  const lockUntil = Number(p.getProperty("LOCK_UNTIL") || 0);
  if (Date.now() < lockUntil) return { ok: false, error: "locked", minutes: Math.ceil((lockUntil - Date.now()) / 60000) };
  if (!p.getProperty("PW_HASH")) return { ok: false, error: "not set up", message: "The admin app is not set up yet. Ask Nova." };

  const good = typeof password === "string" && password.length <= 100 &&
    safeEqual(hashPassword(password, p.getProperty("PW_SALT")), p.getProperty("PW_HASH"));
  if (!good) {
    const fails = Number(p.getProperty("FAILS") || 0) + 1;
    if (fails >= MAX_FAILS) {
      p.setProperties({ FAILS: "0", LOCK_UNTIL: String(Date.now() + LOCK_MINUTES * 60000) });
      return { ok: false, error: "locked", minutes: LOCK_MINUTES };
    }
    p.setProperty("FAILS", String(fails));
    return { ok: false, error: "wrong", triesLeft: MAX_FAILS - fails };
  }
  p.setProperty("FAILS", "0");
  const temporary = p.getProperty("PW_TEMP") === "yes";
  return { ok: true, token: makeToken(), temporary: temporary, data: temporary ? null : readAll() };
}

function makeToken() {
  const exp = String(Date.now() + SESSION_HOURS * 3600000);
  return exp + "." + sign(exp);
}
function sign(exp) {
  const p = props();
  const raw = Utilities.computeHmacSha256Signature(exp + "." + p.getProperty("PW_VER"), p.getProperty("SECRET"));
  return Utilities.base64EncodeWebSafe(raw).replace(/=+$/, "");
}
function checkToken(token) {
  const m = /^(\d{13})\.([\w-]{20,})$/.exec(String(token || ""));
  if (!m || Number(m[1]) < Date.now()) return false;
  return safeEqual(sign(m[1]), m[2]);
}

function changePassword(current, next) {
  const p = props();
  if (typeof current !== "string" || !safeEqual(hashPassword(current, p.getProperty("PW_SALT")), p.getProperty("PW_HASH")))
    return { ok: false, error: "wrong", message: "Your current password is not right." };
  const problem = passwordProblem(next, current);
  if (problem) return { ok: false, error: "weak", message: problem };
  savePassword(next, false);
  return { ok: true, token: makeToken(), data: readAll() };
}

// Same rules as the admin app shows on screen
function passwordProblem(pw, old) {
  pw = String(pw || "");
  if (pw.length < 6) return "Use at least 6 letters or numbers.";
  if (pw.length > 64) return "Use 64 letters or numbers at most.";
  if (pw === old) return "Use a new password, not the old one.";
  if (/^(.)\1+$/.test(pw) || /^(0123456789|123456789|12345678|1234567|123456|654321|password|qwerty|abc123|paradise)$/i.test(pw))
    return "This password is too easy to guess.";
  const digits = pw.replace(/\D/g, "");
  const shop = String(setting("WhatsApp Number") || "").replace(/\D/g, "");
  if (shop && digits.length >= 9 && shop.slice(-9) === digits.slice(-9)) return "Don't use the shop phone number.";
  return "";
}

function safeEqual(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function randomText(n) {
  let s = "";
  while (s.length < n) s += Utilities.getUuid().replace(/-/g, "");
  return s.slice(0, n);
}
// Easy to read out loud: no 0/O, 1/l/I
function tempPassword() {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const hex = Utilities.getUuid().replace(/-/g, "");
  let s = "";
  for (let i = 0; i < 8; i++) s += abc[parseInt(hex.substr(i * 2, 2), 16) % abc.length];
  return s;
}

/* =============================================================
   SHEET HELPERS
   ============================================================= */
function tabOrNull(name) { return SpreadsheetApp.getActive().getSheetByName(name); }
function tab(name) { return tabOrNull(name) || SpreadsheetApp.getActive().insertSheet(name); }
const key = (h) => String(h).trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "item";
const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d));
const cleanText = (v, n) => String(v == null ? "" : v).replace(/[\r\n\t]+/g, " ").trim().slice(0, n);
const cleanPrice = (v) => { const n = Math.round(Number(String(v == null ? "" : v).replace(/[^0-9.]/g, ""))); return n > 0 && n < 1000000 ? n : 0; };
const yesNo = (v) => (v === true || /^(yes|y|true|1)$/i.test(String(v)) ? "yes" : "no");

function menuSheet() {
  const sh = tab(MENU_TAB);
  const vals = sh.getDataRange().getDisplayValues();
  const head = (vals[0] || []).map(key);
  return { sh: sh, vals: vals, head: head, col: (k) => head.indexOf(k) };
}

// Find a menu row by its row number AND name, so a stale phone never edits the wrong drink
function findRow(m, row, name) {
  row = Number(row);
  const nameCol = m.col("name");
  if (!(row >= 2 && row <= m.vals.length) || nameCol < 0) return -1;
  return String(m.vals[row - 1][nameCol]).trim() === String(name || "").trim() ? row : -1;
}

function setCell(m, row, k, value) {
  let c = m.col(k);
  if (c < 0) return;   // column not in this sheet
  m.sh.getRange(row, c + 1).setNumberFormat("@").setValue(String(value));
}

/* Everything the admin app shows */
function readAll() {
  const m = menuSheet();
  const items = m.vals.slice(1).map((r, i) => {
    const o = { row: i + 2 };
    m.head.forEach((h, c) => { if (h) o[h] = String(r[c]).trim(); });
    return o;
  }).filter((o) => o.name && o.category);
  const settings = {};
  const sv = tab(SETTINGS_TAB).getDataRange().getDisplayValues();
  sv.slice(1).forEach((r) => { if (r[0]) settings[key(r[0])] = String(r[1] || "").trim(); });
  return { items: items, settings: settings, photosReady: !!props().getProperty("GITHUB_TOKEN") };
}

/* =============================================================
   2. MENU: prices, sold out, specials, names, add, remove
   ============================================================= */
// changes: [{row, name, set: {price, large_price, special, sold_out, show, name, sinhala_name, description}}]
function saveItems(changes) {
  if (!Array.isArray(changes) || !changes.length) return { ok: true, saved: 0 };
  const m = menuSheet();
  // Check every row first, so either all changes are saved or none
  for (const ch of changes) if (findRow(m, ch.row, ch.name) < 0)
    return { ok: false, error: "stale", message: "The menu was changed somewhere else. Your list is reloaded; please try again." };

  changes.forEach((ch) => {
    const s = ch.set || {}, row = Number(ch.row);
    if ("price" in s && cleanPrice(s.price)) setCell(m, row, "price", cleanPrice(s.price));
    if ("large_price" in s) setCell(m, row, "large_price", cleanPrice(s.large_price) || "");
    if ("special" in s) setCell(m, row, "special", yesNo(s.special));
    if ("sold_out" in s) setCell(m, row, "sold_out", yesNo(s.sold_out));
    if ("show" in s) setCell(m, row, "show", yesNo(s.show));
    if ("sinhala_name" in s) setCell(m, row, "sinhala_name", cleanText(s.sinhala_name, 60));
    if ("description" in s) setCell(m, row, "description", cleanText(s.description, 200));
    if ("name" in s && cleanText(s.name, 60)) setCell(m, row, "name", cleanText(s.name, 60));
  });
  SpreadsheetApp.flush();
  return { ok: true, saved: changes.length };
}

// item: {category, category_sinhala, name, sinhala_name, price, large_price, description}
function addItem(item) {
  const name = cleanText(item.name, 60), category = cleanText(item.category, 40), price = cleanPrice(item.price);
  if (!name || !category || !price) return { ok: false, error: "missing", message: "Group, name and price are needed." };
  const m = menuSheet();
  const nameCol = m.col("name"), catCol = m.col("category");
  if (m.vals.slice(1).some((r) => slug(r[nameCol]) === slug(name)))
    return { ok: false, error: "exists", message: name + " is already on the menu." };

  const values = {
    category: category, category_sinhala: cleanText(item.category_sinhala, 40), name: name,
    sinhala_name: cleanText(item.sinhala_name, 60), price: price, large_price: cleanPrice(item.large_price) || "",
    special: "no", sold_out: "no", show: "yes", description: cleanText(item.description, 200),
  };
  const rowValues = m.head.map((h) => (h in values ? String(values[h]) : ""));

  // Put it under the last drink of the same group (keeps the menu order), else at the end
  let last = -1;
  m.vals.forEach((r, i) => { if (i > 0 && String(r[catCol]).trim().toLowerCase() === category.toLowerCase()) last = i + 1; });
  let row;
  if (last > 0) { m.sh.insertRowAfter(last); row = last + 1; } else { row = m.sh.getLastRow() + 1; }
  m.sh.getRange(row, 1, 1, rowValues.length).setNumberFormat("@").setValues([rowValues]);
  SpreadsheetApp.flush();
  return { ok: true, row: row };
}

// Removed drinks are copied to the "Removed" tab first (a backup), then deleted
function removeItem(rowNum, name) {
  const m = menuSheet();
  const row = findRow(m, rowNum, name);
  if (row < 0) return { ok: false, error: "stale", message: "The menu was changed somewhere else. Please try again." };
  const backup = tab(REMOVED_TAB);
  if (backup.getLastRow() === 0) backup.appendRow(["Removed at"].concat(m.vals[0]));
  backup.appendRow([Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd HH:mm")].concat(m.vals[row - 1]));
  m.sh.deleteRow(row);
  SpreadsheetApp.flush();
  return { ok: true };
}

/* =============================================================
   SETTINGS: phone, hours, closed today, closed dates, notice, links
   ============================================================= */
function setting(name) {
  const vals = tab(SETTINGS_TAB).getDataRange().getDisplayValues();
  const r = vals.find((v) => key(v[0]) === key(name));
  return r ? r[1] : "";
}
function ensureSetting(name, value, help) {
  const sh = tab(SETTINGS_TAB);
  if (sh.getLastRow() === 0) sh.appendRow(["Setting", "Value"]);
  const vals = sh.getDataRange().getDisplayValues();
  const i = vals.findIndex((v) => key(v[0]) === key(name));
  if (i >= 0) return i + 1;
  sh.appendRow([name, ""]);
  const row = sh.getLastRow();
  sh.getRange(row, 2).setNumberFormat("@").setValue(String(value));
  if (help) sh.getRange(row, 1).setNote(help);
  return row;
}
function writeSetting(name, value) {
  const row = ensureSetting(name, "", "");
  tab(SETTINGS_TAB).getRange(row, 2).setNumberFormat("@").setValue(String(value));
}

function saveSettings(s) {
  const out = {};
  const time = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) ? String(v) : null);
  const url = (v) => { v = cleanText(v, 300); return v === "" || /^https:\/\/[^\s"<>]+$/i.test(v) ? v : null; };

  if ("whatsapp_number" in s) {
    let d = String(s.whatsapp_number).replace(/\D/g, "");
    if (/^94\d{9}$/.test(d)) d = "0" + d.slice(2);
    if (!/^0\d{9}$/.test(d)) return { ok: false, error: "phone", message: "Phone number must look like 0712345678." };
    out["WhatsApp Number"] = d;
  }
  if ("open_time" in s || "close_time" in s) {
    const o = time(s.open_time), c = time(s.close_time);
    if (!o || !c) return { ok: false, error: "time", message: "Please pick both the opening and closing time." };
    if (o >= c) return { ok: false, error: "time", message: "Closing time must be after the opening time." };
    out["Open Time"] = o; out["Close Time"] = c;
  }
  if ("closed_today" in s) out["Closed Today"] = yesNo(s.closed_today);
  if ("closed_dates" in s) {
    const days = String(s.closed_dates).split(",").map((d) => d.trim()).filter(Boolean);
    if (days.some((d) => !isDay(d))) return { ok: false, error: "dates", message: "A closed date is not right." };
    const today = Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd");
    out["Closed Dates"] = days.filter((d, i) => d >= today && days.indexOf(d) === i).sort().slice(0, 60).join(", ");
  }
  if ("notice" in s) out["Notice"] = cleanText(s.notice, 140);
  ["instagram", "facebook"].forEach((k) => {
    if (!(k in s)) return;
    const v = url(s[k]);
    if (v === null) throw new Error("The " + k + " link must start with https://");
    out[k === "instagram" ? "Instagram" : "Facebook"] = v;
  });
  Object.keys(out).forEach((name) => writeSetting(name, out[name]));
  SpreadsheetApp.flush();
  return { ok: true };
}

/* =============================================================
   PHOTOS: the admin app sends one small JPEG (800 x 800).
   It is committed to GitHub (images/menu/<drink>.jpg); Cloudflare
   then puts it on the site in about 2 minutes. The Photo cell gets
   the path plus ?v=<time>, so phones load the new photo.
   ============================================================= */
function uploadPhoto(req) {
  const p = props();
  const token = p.getProperty("GITHUB_TOKEN"), repo = p.getProperty("GITHUB_REPO");
  const branch = p.getProperty("GITHUB_BRANCH") || "main";
  if (!token || !repo) return { ok: false, error: "photos off", message: "Photos are not set up yet. Ask Nova." };

  const m = menuSheet();
  const row = findRow(m, req.row, req.name);
  if (row < 0) return { ok: false, error: "stale", message: "This drink is not in the sheet any more." };

  const b64 = String(req.photo || "").replace(/^data:image\/jpeg;base64,/, "");
  if (!/^\/9j\//.test(b64) || b64.length > MAX_PHOTO_BYTES * 1.37) return { ok: false, error: "photo", message: "This photo could not be read. Please try another photo." };

  const path = "images/menu/" + slug(req.name) + ".jpg";
  try {
    githubCommit(token, repo, branch, [[path, b64]], "Photo: " + cleanText(req.name, 60) + " (from shop admin)");
  } catch (err) {
    return { ok: false, error: "github", message: "The photo was not saved (" + String(err.message || err).slice(0, 120) + ")" };
  }
  return setPhoto(row, req.name, path + "?v=" + Date.now());
}

function setPhoto(rowNum, name, value) {
  const m = menuSheet();
  const row = findRow(m, rowNum, name);
  if (row < 0) return { ok: false, error: "stale", message: "This drink is not in the sheet any more." };
  if (m.col("photo") < 0) return { ok: false, error: "no column", message: "The Menu tab has no Photo column." };
  setCell(m, row, "photo", value);
  SpreadsheetApp.flush();
  return { ok: true };
}

// One commit with the GitHub "Git data" API (so Cloudflare builds the site once)
function githubCommit(token, repo, branch, files, message) {
  const api = "https://api.github.com/repos/" + repo + "/git/";
  const gh = (method, path, body) => {
    const r = UrlFetchApp.fetch(api + path, {
      method: method, contentType: "application/json", muteHttpExceptions: true,
      headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
      payload: body ? JSON.stringify(body) : undefined,
    });
    const code = r.getResponseCode();
    if (code >= 300) throw new Error("GitHub " + code + (code === 401 || code === 403 ? ": token wrong or expired" : code === 404 ? ": repo or branch not found" : ""));
    return JSON.parse(r.getContentText());
  };
  const ref = gh("get", "ref/heads/" + branch);
  const parent = gh("get", "commits/" + ref.object.sha);
  const tree = gh("post", "trees", {
    base_tree: parent.tree.sha,
    tree: files.map((f) => ({ path: f[0], mode: "100644", type: "blob", sha: gh("post", "blobs", { content: f[1], encoding: "base64" }).sha })),
  });
  const commit = gh("post", "commits", { message: message, tree: tree.sha, parents: [ref.object.sha] });
  gh("patch", "refs/heads/" + branch, { sha: commit.sha });
  return commit.sha;
}

// Run once from the editor after adding the token (asks Google for permission to talk to GitHub)
function testGitHub() {
  const p = props(), token = p.getProperty("GITHUB_TOKEN"), repo = p.getProperty("GITHUB_REPO");
  if (!token || !repo) { Logger.log("Add GITHUB_TOKEN and GITHUB_REPO in Project Settings -> Script properties first."); return; }
  const r = UrlFetchApp.fetch("https://api.github.com/repos/" + repo, {
    muteHttpExceptions: true, headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json" },
  });
  const code = r.getResponseCode();
  Logger.log(code === 200 ? "OK: the token can see " + repo : "Problem: GitHub answered " + code + " (check the token and GITHUB_REPO)");
}

/* =============================================================
   3. MONEY: income / expenses in a private sheet
   ============================================================= */
const MONEY_COLS = {
  Entries: ["id", "date", "time", "type", "category", "amount", "note", "saved"],
  Categories: ["type", "name"],
};

function moneyBook() {
  const p = props();
  let book = null;
  const id = p.getProperty("MONEY_SHEET_ID");
  if (id) { try { book = SpreadsheetApp.openById(id); } catch (err) { book = null; } }
  if (!book) {
    book = SpreadsheetApp.create("Paradise Juice Bar - Money (private)");
    p.setProperty("MONEY_SHEET_ID", book.getId());
  }
  Object.keys(MONEY_COLS).forEach((name) => {
    if (book.getSheetByName(name)) return;
    const first = book.getSheets()[0];
    const sh = book.getSheets().length === 1 && first.getLastRow() === 0 && !MONEY_COLS[first.getName()] ? first.setName(name) : book.insertSheet(name);
    sh.getRange(1, 1, 1, MONEY_COLS[name].length).setValues([MONEY_COLS[name]]).setFontWeight("bold");
    sh.setFrozenRows(1);
  });
  return book;
}
function moneySheetLink() { Logger.log(moneyBook().getUrl()); }

function moneyRows(book, name) {
  const vals = book.getSheetByName(name).getDataRange().getDisplayValues();
  const head = MONEY_COLS[name];
  return vals.slice(1).filter((r) => r[0]).map((r) => { const o = {}; head.forEach((h, i) => { o[h] = r[i]; }); return o; });
}

// Entries between two days + the owner's categories + website orders per day (a guide only)
function moneyLoad(from, to) {
  if (!isDay(from) || !isDay(to) || from > to) return { ok: false, error: "dates" };
  const book = moneyBook();
  const inRange = (d) => d >= from && d <= to;
  const entries = moneyRows(book, "Entries").filter((e) => inRange(e.date))
    .map((e) => ({ id: e.id, date: e.date, time: e.time, type: e.type, category: e.category, amount: Number(e.amount) || 0, note: e.note }));

  const orders = {};
  const osh = tabOrNull(ORDERS_TAB);
  if (osh && osh.getLastRow() > 1) {
    osh.getRange(2, 1, osh.getLastRow() - 1, 5).getValues().forEach((r) => {
      const d = r[0] instanceof Date ? Utilities.formatDate(r[0], TZ, "yyyy-MM-dd") : String(r[0]).trim();
      if (!inRange(d)) return;
      const o = orders[d] || (orders[d] = { count: 0, total: 0 });
      o.count++; o.total += Number(r[4]) || 0;
    });
  }
  return { ok: true, from: from, to: to, entries: entries, categories: moneyRows(book, "Categories"), orders: orders };
}

// entry: {id, date, time, type: "in"|"ex", category, amount, note}. Same id again = edit.
function moneySave(e) {
  const id = /^[\w-]{6,40}$/.test(String(e.id)) ? String(e.id) : "";
  const type = e.type === "in" ? "in" : e.type === "ex" ? "ex" : "";
  const amount = cleanPrice(e.amount), category = cleanText(e.category, 40);
  if (!id || !isDay(e.date) || !/^\d{2}:\d{2}$/.test(String(e.time)) || !type || !amount || !category)
    return { ok: false, error: "missing", message: "Please add the amount and pick a type." };
  const sh = moneyBook().getSheetByName("Entries");
  const values = [id, e.date, e.time, type, category, amount, cleanText(e.note, 120), Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd HH:mm:ss")].map(String);
  const ids = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getDisplayValues().map((r) => r[0]) : [];
  const i = ids.indexOf(id);
  const row = i >= 0 ? i + 2 : sh.getLastRow() + 1;
  sh.getRange(row, 1, 1, values.length).setNumberFormat("@").setValues([values]);
  SpreadsheetApp.flush();
  return { ok: true, id: id };
}

function moneyDelete(id) {
  const sh = moneyBook().getSheetByName("Entries");
  const ids = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getDisplayValues().map((r) => r[0]) : [];
  const i = ids.indexOf(String(id));
  if (i >= 0) sh.deleteRow(i + 2);
  return { ok: true };
}

function moneyCategory(type, name) {
  type = type === "in" ? "in" : "ex";
  name = cleanText(name, 30);
  if (!name) return { ok: false, error: "missing" };
  const book = moneyBook();
  const have = moneyRows(book, "Categories").some((c) => c.type === type && c.name.toLowerCase() === name.toLowerCase());
  if (!have) book.getSheetByName("Categories").appendRow([type, name]);
  return { ok: true, categories: moneyRows(book, "Categories") };
}
