# Owner admin app: Nova ගේ setup steps (පිළිවෙළට)

මේ steps කරන්නේ **එක පාරයි**. පිළිවෙළට කරන්න. හැම step එකකටම "Why" එකකුත් තියෙනවා.

| කොටස | කාලය |
|---|---|
| A. Sheet එකේ privacy check | 2 min |
| B. Apps Script code එක update | 10 min |
| C. Photos සඳහා GitHub token | 10 min |
| D. Site එක deploy + test | 15 min |
| E. Android APK හදන්න | 20 min |
| F. Owner ට දෙන්න | 10 min |

---

## A. Sheet එකේ privacy check (Publish to web)

Website එක Menu සහ Settings tabs "Publish to web" CSV links වලින් කියවනවා. **Orders tab එක publish වෙන්න හොඳ නැහැ.**

1. Menu Google Sheet එක open කරන්න → **File → Share → Publish to web**.
2. **Published content** යටතේ "Entire document" තියෙනවා නම්, ඒක **Menu** සහ **Settings** විතරක් තෝරලා තියෙන විදිහට හදන්න.
3. Sheet එකේ **Share** button එකේ "General access" = **Restricted** ද බලන්න.

**Why:** Publish කරපු tab එකක් ඕනම කෙනෙක්ට link එකෙන් කියවන්න පුළුවන්. Orders, Removed tabs private තියෙන්න ඕන. Money data වෙනම private sheet එකක තියෙන්නේ ඒ නිසයි.

## B. Apps Script code එක update කරන්න

1. Menu Sheet → **Extensions → Apps Script**.
2. **Backup:** දැනට තියෙන `Code.gs` එකේ code එක **Ctrl+A, Ctrl+C** කරලා Notepad එකක save කරන්න (`old-Code.gs.txt`). ප්‍රශ්නයක් උනොත් ආපහු දාන්න පුළුවන්.
3. Apps Script එකේ `Code.gs` → **Ctrl+A → Delete** → repo එකේ `apps-script/Code.gs` එක copy කරලා paste කරන්න → **Save** (Ctrl+S).
4. උඩ function list එකෙන් **setup** තෝරලා **Run**.
   - Google permission අහනවා: **Review permissions** → ඔයාගේ account → **Advanced** → **Go to ... (unsafe)** → **Allow**. (ඔයාගේම script එකක් නිසා මේක normal.)
5. යට **Execution log** එකේ පේනවා:
   - `Temporary owner password: xxxxxxxx` ← මේක ලියාගන්න.
   - `Private money sheet: https://docs.google.com/...` ← Money data තියෙන private sheet එක (Drive එකේ "Paradise Juice Bar - Money (private)").
6. **Deploy → Manage deployments → ✏ Edit → Version: New version → Deploy.**
   - **New deployment එකක් හදන්න එපා.** Edit කරාම URL එක වෙනස් වෙන්නේ නැහැ, ඒ නිසා `menu.js` එකේ `ordersUrl` එක වෙනස් කරන්න ඕන නැහැ.
7. Settings tab එකේ අලුතෙන් **Closed Dates** row එකක් ඇවිත් තියෙනවා. ඒක delete කරන්න එපා.

**Why:** පරණ order-saving code එක අලුත් code එකේ ඇතුලෙම තියෙනවා (action එකක් නැති POST = website order). ඒ නිසා orders save වෙන එක කැඩෙන්නේ නැහැ.

**Password ගැන:** Password එක sheet එකේ හෝ code එකේ save වෙන්නේ නැහැ. Script properties වල තියෙන්නේ salt + SHA-256 hash එක විතරයි. Owner ගේ password එක ඔයාටවත් බලන්න බැහැ. අමතක උනොත්: function list → **resetPassword** → Run → log එකේ අලුත් temporary password එක.

## C. Photos සඳහා GitHub token එක

Owner photo එකක් දැම්මාම script එක ඒක repo එකේ `images/menu/` ට commit කරනවා. Cloudflare විනාඩි 1-2 කින් site එකට දානවා.

1. github.com → ඔයාගේ photo එක (උඩ දකුණු) → **Settings** → වම් පැත්තේ යට **Developer settings**.
2. **Personal access tokens → Fine-grained tokens → Generate new token**.
3. Name: `Paradise admin photos`. Expiration: **1 year** (calendar එකේ reminder එකක් දාන්න).
4. Repository access: **Only select repositories** → `TheParadiseJuiceBar`.
5. Permissions → Repository permissions → **Contents: Read and write**. වෙන කිසිම දෙයක් නැහැ.
6. **Generate token** → copy කරන්න (`github_pat_...`). GitHub ඒක පෙන්නන්නේ එක පාරයි.
7. Apps Script → ⚙ **Project Settings** → **Script properties** → **Add script property**:
   - `GITHUB_TOKEN` = copy කරපු token එක
   - `GITHUB_REPO` = `Udayanga2151/TheParadiseJuiceBar`
   - (branch එක `main` නෙවෙයි නම් විතරක්) `GITHUB_BRANCH`
8. **Save script properties** → editor එකේ **testGitHub** → **Run** → Allow → log එකේ **OK** එන්න ඕන.
9. ආයෙත් **Deploy → Manage deployments → Edit → New version → Deploy**.

**Why:** Token එක script properties වල නිසා website code එකේ, sheet එකේ, GitHub එකේ කොහෙවත් පේන්නේ නැහැ. "Only select repositories + Contents" නිසා token එක leak උනත් කරන්න පුළුවන් හානිය අඩුයි (least privilege).

**වැදගත්:** දැන් admin app එකත් GitHub එකට commit කරනවා. ඒ නිසා ඔයා code change එකක් push කරන්න කලින් **හැම වෙලාවෙම Pull කරන්න** (VS Code: Sync / Pull). නැත්නම් push එක reject වෙනවා.

## D. Site එක deploy කරලා test කරන්න

1. PR එක merge කරන්න (`feature/admin-panel` → `main`). Cloudflare auto deploy වෙනවා.
2. ඔයාගේ phone එකේ Chrome එකෙන් `https://theparadisejuicebar.com/admin.html` open කරන්න.
3. B5 එකේ temporary password එකෙන් login → අලුත් password එකක් හදන්න (test එකට විතරයි).
4. Test කරන්න:
   - Price එකක් වෙනස් කරලා **Save** → Sheet එකේ Menu tab එක වෙනස් වෙලාද බලන්න → විනාඩි 5කින් site එකේ.
   - Drink එකකට photo එකක් → GitHub එකේ "Photo: ... (from shop admin)" commit එකක් → විනාඩි 2-5කින් site එකේ.
   - Shop & hours → closed day එකක් add කරලා remove කරන්න.
   - Money → Income/Expense එකක් → Reports.
   - **View site** → යට වම් පැත්තේ **Back to Admin** button එක පේනවද.
   - Site එකෙන් test order එකක් WhatsApp කරන්න → **Orders tab** එකේ row එකක් ආවද (පරණ feature එක කැඩිලා නැද්ද).
5. Test වලින් පස්සේ test entries delete කරන්න, prices ආපහු හදන්න.
6. Apps Script → **resetPassword** → Run → owner ට දෙන්න අලුත් temporary password එක ලියාගන්න.

## E. Android APK හදන්න (PWABuilder, free)

APK එක ඇතුලේ තියෙන්නේ අපේ `admin.html` page එකම (Trusted Web Activity). ඒ නිසා site එක update කරාම app එකත් auto update වෙනවා. අලුත් APK යවන්න ඕන නැහැ.

1. Computer එකේ Chrome එකෙන් **https://www.pwabuilder.com** → URL: `https://theparadisejuicebar.com/admin.html` → **Start**.
2. Report එක ආවම **Package for stores** → **Android** → **Generate Package** (Options):
   - Package ID: `com.theparadisejuicebar.admin`
   - App name: `Paradise Admin`, Launcher name: `Paradise Admin`
   - Signing key: **Create new** (නම, email එක ඔයාගේ)
3. Zip එක download කරලා extract කරන්න. ඇතුලේ (නම් පොඩ්ඩක් වෙනස් වෙන්න පුළුවන්):
   - `*.apk` ← owner ට යවන්නේ මේක
   - `*.aab` ← Play Store එකට විතරයි (දැන් ඕන නැහැ)
   - `signing.keystore` + `signing-key-info.txt` ← **ගොඩක් වැදගත්**
   - `assetlinks.json`
4. **Keystore backup:** `signing.keystore` සහ `signing-key-info.txt` ඔයාගේ private Google Drive එකේ folder එකකට දාන්න. **GitHub එකට දාන්න එපා.** මේක නැති උනොත් app එක update කරන්න බැහැ.
5. Zip එකේ `assetlinks.json` එකේ තියෙන `sha256_cert_fingerprints` value එක copy කරලා repo එකේ `.well-known/assetlinks.json` එකේ `REPLACE_WITH_...` තැනට දාන්න. `package_name` එක zip එකේ එකට සමානද බලන්න.
6. Branch → commit → PR → merge. Browser එකේ `https://theparadisejuicebar.com/.well-known/assetlinks.json` open වෙනවද බලන්න.
7. **ඔයාගේ phone එකේ මුලින් test කරන්න:** APK එක install කරලා open කරන්න. උඩ **URL bar එකක් පේන්නේ නැත්නම්** assetlinks හරි. URL bar එකක් පේනවා නම් fingerprint එක හරිද බලන්න (Chrome cache නිසා පැයක් විතර යන්නත් පුළුවන්).

**Why TWA:** පොඩි APK එකක් (~1 MB), Chrome engine එකම නිසා fast සහ secure, app code එක වෙනම maintain කරන්න ඕන නැහැ. Capacitor/React Native වලට Android Studio, build, update APK යවන එක ඕන වෙනවා.

## F. Owner ට දෙන්න

1. WhatsApp එකෙන් owner ට යවන්න: **APK file එක** + `docs/owner-guide.md` එකේ තියෙන install steps (copy-paste කරන්න පුළුවන්).
2. **Temporary password එක WhatsApp chat එකේම යවන්න එපා.** Call එකකින් කියන්න, නැත්නම් කඩේට ගිහින් දෙන්න.
3. Owner app එක open කරලා temporary password එකෙන් login වෙනවා → app එකම අලුත් password එකක් හදන්න කියනවා. ඊට පස්සේ password එක දන්නේ owner විතරයි.
4. Owner ට පෙන්නන්න: Menu → drink එකක් → price / Sold out / Special → **Done** → **Save**; Photo; Shop & hours; Money; View site / Back to Admin.

---

## ප්‍රශ්න ආවොත් (Troubleshooting)

| පේන දේ | හේතුව / විසඳුම |
|---|---|
| "Please log in again." | Login එක පැය 12කින් expire වෙනවා, නැත්නම් password එක වෙනස් කළා. ආයෙත් login. |
| "Too many wrong tries" | වැරදි 5ක් → විනාඩි 15 lock. ඉවසලා try කරන්න, නැත්නම් Nova `resetPassword`. |
| "Photos are not set up yet" | C කොටස (GitHub token) කරලා නැහැ. |
| "token wrong or expired" | GitHub token එක expire වෙලා. අලුත් එකක් හදලා `GITHUB_TOKEN` replace කරන්න (deploy ඕන නැහැ). |
| Change එක site එකේ පේන්නේ නැහැ | Publish to web CSV update වෙන්න විනාඩි 5ක් විතර යනවා. |
| Admin app එකේ "server" error | Apps Script → **Executions** එකේ error එක බලන්න. |
| Script code එක වෙනස් කළාට වැඩ නැහැ | **Manage deployments → Edit → New version** කළාද? |
