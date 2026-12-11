# ADR 0001: Owner admin app on Google Apps Script + Trusted Web Activity

- Status: Accepted
- Date: 2026-12-11

## Context
The shop owner needs to change the menu, prices, photos, specials, hours and closed days without Nova,
and keep a simple income / expense record. It must install on the owner's Android phone from a WhatsApp file.
The site is static (Cloudflare) and reads the menu from a published Google Sheet. Budget: free.

## Decision
1. **Backend: the existing Google Apps Script**, extended. Free, already used for order logging, the owner's
   data stays in Google Sheets they can open. No new server, database or paid service.
2. **Password: salted, iterated SHA-256 hash in Script properties**, never the password itself. Login returns a
   signed (HMAC-SHA256) token that expires in 12 hours; a new password invalidates old tokens. 5 wrong tries =
   15 minute lock. Apps Script has no bcrypt/argon2, so iterated SHA-256 is the best built-in option.
3. **Photos: committed to the GitHub repo** (`images/menu/`) by the script with a fine-grained token
   (one repo, Contents only). Served by Cloudflare from our own domain (fast, cached). Resized to 800 × 800 JPEG on
   the phone first, so uploads are small.
4. **Money: a separate private spreadsheet**, so it can never be exposed by "Publish to web".
5. **Android: Trusted Web Activity APK from PWABuilder** for `admin.html`, verified with `assetlinks.json`.

## Alternatives considered
- Firebase / Supabase backend: real database and auth, but new accounts, rules and costs to maintain.
- Photos on Google Drive: no GitHub token needed, but Drive image links are slow, rate-limited and change often.
- Capacitor or a native app: more control, but needs Android Studio builds and a new APK for every change.
- Plain "Add to Home screen" (no APK): simplest, but Nova wanted an APK file to send on WhatsApp.

## Consequences
- Menu changes reach the site in about 5 minutes (Publish-to-web refresh).
- The admin app makes commits, so Nova must pull before pushing.
- The GitHub token expires yearly and must be renewed.
- The APK signing key must be kept safe outside the repo, or the app can't be updated.
