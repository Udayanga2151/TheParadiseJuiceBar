# The Paradise Juice Bar website

A one-page, mobile-first menu site. Customers scan a QR code, browse drinks, and send their order on WhatsApp.

## Files

| File | What it is |
| --- | --- |
| `menu.js` | **All menu data.** Shop name, WhatsApp number, hours, categories, drinks, prices, ingredients, benefits. Edit this to change anything on the menu. |
| `index.html` | The page structure. |
| `styles.css` | Colours, fonts and layout. Colours are at the top (`:root`). |
| `app.js` | Menu, cart and WhatsApp logic. No need to edit. |
| `admin.html`, `admin.js`, `admin.css` | **Owner admin app** (login, menu, prices, photos, specials, hours, closed days, order phone, money). |
| `admin.webmanifest`, `admin-sw.js`, `icons/admin-*` | Lets Android install the admin page as an app (APK made with PWABuilder). |
| `.well-known/assetlinks.json` | Proves the Android app belongs to this site (hides the browser bar in the app). |
| `apps-script/Code.gs` | Google Apps Script backend: website orders, admin actions, password, photos, money. |
| `apps-script/SETUP.md` | **Nova's one-time setup steps** (Sinhala), in order. |
| `docs/owner-guide.md` | Install + use steps to send to the shop owner on WhatsApp. |
| `_headers` | Cloudflare headers: admin page hidden from Google and never cached. |

`menu.js` holds the real Paradise menu (41 drinks). If a Google Sheet is linked, the sheet wins and `menu.js` is the backup.

## Edit the menu from Google Sheets (recommended)

Prices, drinks, specials, sold-out items and open/close times can be changed from a Google Sheet, with no code.
Steps (Sinhala): `guides/google-sheet-setup.md`. Going live (local server, hosting, domain, testing, handover): `guides/go-live-guide.md`. Template: `sheet-template/paradise-menu-sheet.xlsx`.

## Owner admin app

The owner changes everything from the **Paradise Admin** Android app (or `https://theparadisejuicebar.com/admin.html`):
menu, prices, large prices, sold out, specials, add / remove drinks, drink photos, open and close time,
"Closed today", closed days, notice, social links, the WhatsApp order number, and daily income / expenses with
week / month / year reports. The owner sets their own password.

How it works: `admin.js` → Apps Script (`apps-script/Code.gs`) → writes to the Google Sheet (menu) or a private
money sheet; photos are committed to `images/menu/` in this repo. The site keeps reading the sheet as before.
Setup: `apps-script/SETUP.md`. Design decision: `docs/decisions/0001-owner-admin-app.md`.

**Because the admin app commits photos to GitHub, always Pull before you push.**

## Common changes (all in `menu.js`)

- **WhatsApp number:** `whatsapp: "94712582689"` → country code + number, no `+`, no leading `0`.
- **Price:** change the numbers in `prices: { Regular: 450, Large: 650 }`. A drink with one size: `prices: { Regular: 250 }`.
- **Sold out today:** add `soldOut: true` to a drink.
- **Today's special:** add `special: true` to a drink.
- **Real photo:** put the photo in an `images/` folder and set `image: "images/mango.webp"`.
- **New drink:** copy one `{ ... }` block, give it a new `id`, and set `cat` to a category id.

## Speed

The whole site is about 22 KB gzipped. Fonts load without blocking the first paint, and the last Google Sheet copy is cached on the phone so the menu shows instantly before the fresh sheet arrives.

## QR codes

Make one QR per table that points to your site with the table number:

- Table 5 → `https://yourdomain.com/?table=5`
- Takeaway counter → `https://yourdomain.com/?table=takeaway`

The table number is added to the WhatsApp message automatically.

## Hosting (free)

Live on Cloudflare at `https://theparadisejuicebar.com`. A push to `main` on GitHub deploys the site. No server or database is needed.

To preview on your computer, open `index.html` in a browser.
