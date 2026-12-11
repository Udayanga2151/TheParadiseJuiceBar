# Changelog

All notable changes to this site. Newest first.

## [1.1.0] - 2026-12-11
### Added
- Owner admin app (`admin.html`, `admin.js`, `admin.css`): password login, menu / prices / large prices,
  sold out, today's specials, add and remove drinks (removed rows kept in a "Removed" tab), drink photos
  (cropped and resized on the phone, saved to `images/menu/` through GitHub), open / close time,
  "Closed today", closed days (holidays), notice, Facebook / Instagram links, WhatsApp order number.
- Money: daily income and expense entries in a private Google Sheet, week / month / year reports with a
  bar chart and category totals, share a report on WhatsApp. Website orders are shown as a guide.
- Password security: salted + hashed (1000 rounds SHA-256), owner sets their own password on first login,
  12-hour signed login sessions, 5 wrong tries lock the login for 15 minutes.
- Android app support: `admin.webmanifest`, `admin-sw.js`, admin icons, `.well-known/assetlinks.json`
  (APK made with PWABuilder, Trusted Web Activity).
- "Back to Admin" button on the menu site, shown only to the owner who came from the admin app.
- `apps-script/Code.gs` and `apps-script/SETUP.md` in the repo (the script was only in Google before).
- `_headers`: admin page `noindex` and `no-cache`; photo caching.
### Changed
- Closed days from the sheet show "Closed today" on that day and a "Closed on ..." notice in the week before.
- A drink photo that can't load falls back to the drawn glass.
- Fallback WhatsApp number in `menu.js` is now 0712582689 and closing time 8 PM (the sheet still wins).
- Cache version `?v=5`.

## [1.0.0] - 2026-11-09
- Live QR menu site with Google Sheet menu, WhatsApp ordering, order log, SEO, Directions button.
