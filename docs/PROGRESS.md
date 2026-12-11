# Progress log

Short session notes: what was done, what is next. Newest first.

## 2026-12-11
**Done**
- Built the owner admin app on branch `feature/admin-panel` (modelled on the Kitchen Master admin):
  menu, photos, specials, hours, closed days, order phone, money + reports, own password.
- Apps Script backend now in the repo (`apps-script/Code.gs`), keeps the old order logging.
- Android app files (manifest, service worker, icons, assetlinks template).
- Tested in a phone-sized browser against a fake backend (24 screens, login / password / save / photo /
  add / specials / hours / phone / money / reports / Back to Admin), and the password + session code with
  real SHA-256 / HMAC in Node.

**Next**
- Nova: follow `apps-script/SETUP.md` (A to F): Publish-to-web check, script update, GitHub token, deploy,
  PWABuilder APK, fingerprint in `assetlinks.json`, send APK to the owner.
- Update the project handbook PDF (admin chapter).

## 2026-11-25
- Drew the first admin design (8 screens). No code changes.

## 2026-11-09
- Added Directions button, new drinks, cache `?v=4`.
