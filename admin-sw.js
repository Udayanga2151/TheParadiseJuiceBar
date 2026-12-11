/*
  Service worker for the owner admin app (admin.html).
  Android needs one to install the page as an app. It does NOT keep
  menu or money data on the phone: every request goes to the network.
  If there is no internet, the owner sees a short message instead of a blank page.
*/
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", function (e) {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(function () {
    return new Response(
      '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#050506;color:#f5f5f7;font:18px system-ui;text-align:center;padding:24px">' +
      "<div><h1 style=\"font-size:24px\">No internet</h1><p>Please turn on mobile data or Wi-Fi, then try again.</p>" +
      '<button onclick="location.reload()" style="font:inherit;font-weight:700;padding:14px 28px;border:0;border-radius:16px;background:#e11d48;color:#fff">Try again</button></div>',
      { headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }));
});
