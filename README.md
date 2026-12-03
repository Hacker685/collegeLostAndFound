# CampusFind – campus lost & found (HTML + CSS + JavaScript + SQL)

Node.js server + SQLite database. **No packages to install.** Needs **Node 22.13 or newer**.

## Run it
```
cd collegelostandfound
node server.js            (or: npm start)
```
Open **http://localhost:3000** in your browser (always through this address - not Live Server or by double-clicking a file).
The database file `campusfind.db` is created on first run with demo data.

| Account | Email | Password |
|---|---|---|
| Demo member | `maya@nielsbrock.dk` (also alex, sam, jamie, noah, ava) | `campus123` |
| Admin | `admin@nielsbrock.dk` | `admin12345` |

Only **@nielsbrock.dk** email addresses can register. (An older `campusfind.db` keeps its existing accounts, e.g. `maya@campus.edu`, which still sign in.)

Other commands: `npm test` (17 automated tests) · `npm run backup` (copies the database into `backups/`).

## Settings (environment variables, all optional)
| Variable | What it does |
|---|---|
| `PORT` | Port to listen on (default 3000) |
| `DB_FILE` | Database file path (default `campusfind.db`) |
| `NODE_ENV=production` | No demo data; if `ADMIN_PASSWORD` is not set, a random admin password is generated and printed once |
| `ADMIN_PASSWORD` | Password for the first admin account |
| `ALLOWED_EMAIL_DOMAIN` | Email domain allowed to register (default `nielsbrock.dk`; set it to an empty value to allow any email) |
| `RATE_LIMIT_MULTIPLIER` | Multiplies the per-route rate limits (default 1; only the automated tests raise it) |
| `COOKIE_SECURE=1` | Adds the `Secure` flag to the session cookie (use when the site is served over HTTPS) |
| `TRUST_PROXY=1` | Use `X-Forwarded-For` / `X-Forwarded-Proto` from a reverse proxy (needed for correct IPs and HTTPS detection behind one) |

## Who works on what
Each member owns **one page = 4 files**. The admin and account pages belong with Member 4.

| Page | Owner | HTML | CSS | JavaScript | API |
|---|---|---|---|---|---|
| Browse items + **Download as PDF** | Member 1 | `public/browse.html` | `css/browse.css` | `js/browse.js` | `routes/browse.js`, `routes/export.js` (+ `lib/pdf.js`, `lib/pdf-fonts.js`) |
| Report item + **photo (camera / file)** | Member 2 | `public/report.html` | `css/report.css` | `js/report.js` | `routes/report.js`, `routes/images.js` (+ `lib/jpeg.js`) |
| My reports | Member 3 | `public/manage.html` | `css/manage.css` | `js/manage.js` | `routes/manage.js` |
| Sign in / register | Member 4 | `public/login.html` | `css/login.css` | `js/login.js` | `routes/auth.js` |
| Account (change password) | Member 4 | `public/account.html` | `css/account.css` | `js/account.js` | `routes/auth.js` |
| Admin | Member 4 | `public/admin.html` | `css/admin.css` | `js/admin.js` | `routes/admin.js` |

**Shared files** (change only after agreeing as a team): `public/css/base.css`, `public/js/common.js`, `server.js`, `lib/db.js`, `lib/sessions.js`, `schema.sql`.

## Search and filters
- **Browse items:** search box (max 60 characters), a type/status filter (All / Lost / Found / Returned) and a **category filter** (Accessories, Electronics, Books & Notes, Stationery, Keys, Clothing, Other). They combine, update the count (“Showing 3 of 3 reports”), work together with *Load more*, and a **Clear filters** button appears when any is active. The server validates every value (unknown category/filter, search over 60 characters, non-numeric page → `400` with a message shown under the filters).
- **My reports:** search (title, description, place, category, type) plus filters for **type**, **category** and **status** (Open, Returned, Awaiting approval, Rejected). They combine, show “Showing X of Y reports”, give a helpful message when nothing matches, and stay applied after you edit, mark returned or delete a report.

## Photos of items (camera or file)
- On **Report item** the *Add photo* button first opens an **“Allow access?”** window that explains what will be used. Nothing is accessed until the person chooses:
  - **📷 Allow camera & take photo** - only now does the browser show its own camera permission prompt. A live preview opens, *Take photo* captures the picture and the camera is switched off again (also when the window is closed or Esc is pressed). Friendly messages are shown when the camera is blocked, missing or busy.
  - **📁 Choose a file…** - opens the browser's file picker; the site only receives the one image that was picked.
- After taking or choosing a photo, a **resize / crop step** opens. Its frame is the same **4:3** frame the Browse cards (and the PDF) use, so what you see is what everyone else sees. Drag the picture to move it, use the zoom slider (or mouse wheel, or the +/- and arrow keys when the frame is focused) to resize it, *Fill frame* to cover the frame or *Fit whole photo* to show it all. Photos smaller than 200 × 150 pixels are refused. The result is saved as a 1024 × 768 JPEG (under 700 KB) and is **uploaded only when the report is submitted**; *Resize / crop* lets you adjust it again before submitting. The server checks it again (real JPEG, max 4096 px, colour or grey), **removes EXIF/GPS and other hidden data**, cuts off anything after the image, and stores it in the `ItemImages` table.
- Photos of **approved** reports are public. Photos of pending/rejected reports are visible only to the owner and admins, who see them while moderating. Changing a photo sends the report back for approval.
- Photos appear on the Browse cards (in a 4:3 frame), in *My reports* and on the Admin page.
- The camera works on `http://localhost` and on **https://** sites (browsers block it on plain `http://` addresses). The file option works everywhere.

## Download as PDF (home page, signed-in members)
After signing in, the Browse (home) page shows **Download items as PDF**:
- **Listed month** - *All months* or any month that has listed items (based on the report date).
- **Items** - *All items*, *Lost items*, *Found items* or *Yet to be found* (lost items that have not been returned yet).
- The page shows how many items will be included, then **⬇ Download as PDF** saves an A4 PDF with a header, summary counts, one card per item (photo, name, Lost/Found, status, category, place, date, description, who posted it) and page numbers. Contact details are never included. At most the 200 most recent matching items are printed.
- The PDF is generated on the server with no extra packages. Text supports æ ø å and other Western European letters; emoji are left out and characters outside that set (e.g. Chinese) print as `?`.

## What makes it a complete, secure website

**Password hashing** – passwords are hashed with scrypt and a random 16-byte salt per user, and compared in constant time. Unknown emails take the same time as wrong passwords. The server enforces the password rules (8–72 characters, a letter and a number, not a common password, not containing the email name).

**College email only** – registration is limited to `@nielsbrock.dk` addresses, checked in the browser and again on the server (look-alikes such as `@evilnielsbrock.dk` or `@nielsbrock.dk.evil.com` are refused).

**Authentication** – random 192-bit session IDs in an `HttpOnly`, `SameSite=Strict` cookie (`Secure` over HTTPS). Sessions are stored on the server and expire after **2 hours without activity or 24 hours in total**. Five wrong passwords lock that email for 15 minutes, and each IP is rate limited. Changing a password signs out all other sessions. New accounts must be approved by an admin before they can sign in, and an account that is rejected is signed out immediately.

**Authorization** – every API route declares who may use it (`auth` = signed in, `admin` = administrators only) and the server checks it, not the page. Users can only read, edit, delete or mark their own reports. Pending/rejected reports are invisible to everybody except the owner and admins.

**API handling** – consistent JSON and status codes (200/201, 400, 401, 403, 404, 405, 409, 413, 429, 500), server-side validation of every field, parameterised SQL only, request size limit, invalid JSON rejected, one central error handler (users never see internal errors), CSRF protection (cross-site `Origin` is refused), rate limits (300 requests/min per visitor plus tighter limits on sign-in, sign-up, posting and contacting), and pagination on the item list. Failed requests are logged to the console.

**Security headers** – `Content-Security-Policy` (including `frame-ancestors 'none'`), `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` (camera allowed only for our own pages), `Cache-Control: no-store` on API responses and HSTS over HTTPS. Static files are served only from `public/`, only for known file types, with path-traversal protection.

**Database management** – normalised tables with primary keys, foreign keys (`ON DELETE CASCADE`), `UNIQUE`, `NOT NULL` and `CHECK` constraints; indexes on the columns used for filtering and joins; **numbered migrations** tracked with `PRAGMA user_version` (old databases are upgraded automatically and nothing is lost); an `AuditLog` table; and `npm run backup` for consistent backups.

**Admin tools** – approve/reject accounts and reports, delete inappropriate reports, issue a temporary password when somebody forgets theirs (shown once, the user is signed out everywhere and any "too many attempts" lock on the account is cleared), and see the latest admin actions.

## API reference
`auth` = must be signed in · `admin` = administrators only

| Method & path | Who | What it does |
|---|---|---|
| `POST /api/auth/register` | anyone | Request an account (starts as Pending) |
| `POST /api/auth/login` | anyone | Sign in (approved accounts only) |
| `POST /api/auth/logout` | anyone | Sign out |
| `GET /api/auth/me` | anyone | Who am I (`user: null` when signed out) |
| `POST /api/auth/password` | auth | Change own password `{ current, next }` |
| `GET /api/items?search=&filter=&category=&page=&pageSize=` | anyone | Approved reports, one page: `{ items, total, page, pages }`. `filter` = All, Lost, Found or Returned; `category` = All or one of the 7 categories; `search` max 60 characters. A wrong value gets a `400` with a clear message. |
| `GET /api/stats` | anyone | Counts of approved reports |
| `POST /api/items/:id/contact` | auth | Message the person who posted |
| `POST /api/items` | auth | Create a report (Pending, unless admin); returns `{ approval, id }` |
| `GET /api/items/:id/image` | anyone* | The photo (*approved reports: public; otherwise owner/admin only) |
| `PUT /api/items/:id/image` · `DELETE /api/items/:id/image` | auth, owner | Add/replace (raw `image/jpeg` body, max 1 MB) / remove the photo |
| `GET /api/export/months` · `/api/export/count?month=&filter=` | auth | Months with items / how many items a PDF would contain |
| `GET /api/export/items.pdf?month=2026-10&filter=all\|lost\|found\|yet_to_be_found` | auth | Download the PDF |
| `GET /api/items/:id` · `PUT /api/items/:id` | auth, owner | Read / edit own report (edit goes back to Pending) |
| `GET /api/my/items` · `GET /api/my/messages` | auth | My reports / messages about them |
| `POST /api/my/items/:id/returned` · `DELETE /api/my/items/:id` | auth, owner | Mark returned / delete |
| `GET /api/admin/summary` · `/users?status=` · `/items?status=` · `/audit` | admin | Counts, lists (Pending/Approved/Rejected), activity log |
| `POST /api/admin/users/:id/approve` · `/reject` | admin | Decide on an account |
| `POST /api/admin/items/:id/approve` · `/reject` | admin | Decide on a report |
| `DELETE /api/admin/items/:id` | admin | Remove a report |
| `POST /api/admin/users/:id/reset-password` | admin | Issue a temporary password |

## Database (schema.sql)
`Users` (UserID, FullName, Email, PasswordHash, DateRegistered, Role, Approval) ·
`Items` (ItemID, UserID, Title, Type, Category, Description, Location, DateReported, Emoji, Status, Approval) ·
`Messages` (MessageID, ItemID, FromUserID, Body, DateSent) ·
`ItemImages` (ItemID, Data, Width, Height, Components, Tag, Updated) ·
`AuditLog` (LogID, AdminID, Action, TargetType, TargetID, Detail, DateLogged)

## Deploying for real (what this project deliberately leaves to the hosting)
- **HTTPS**: run behind a reverse proxy that provides it (Caddy, nginx, a hosting platform) and set `TRUST_PROXY=1` and `COOKIE_SECURE=1`.
- **Email verification and "forgot password" by email** need an email service (SMTP). Until then the admin issues temporary passwords, and `ALLOWED_EMAIL_DOMAIN` limits who can sign up.
- **More than one server process**: sessions and rate-limit counters live in memory, so use one process (or move them to a shared store).
- Never share or commit `campusfind.db` or `backups/` - they contain password hashes and photos.
