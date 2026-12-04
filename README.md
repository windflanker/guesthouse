# Officers' Guest House

Online requests for guest rooms, a bookings desk for the managers, and an admin area.
Built on the Tawang Guest Rooms code base. Two locations: MARATHA Offrs' Mess (12 rooms) and DOMI (4 rooms).

```
frontend/   React + Vite website      -> Cloudflare Pages: https://guesthouse-ccg.pages.dev
backend/    Node.js + Express API     -> hosted on Render (free or paid)
            data in MongoDB Atlas     -> free M0 cluster
```

| Page | Address | Who |
| --- | --- | --- |
| Request a room / Check my request | `/` | Anyone |
| Bookings desk | `/manager` | Managers and admins (sign-in + captcha) |
| Admin | `/admin` | Admins (sign-in + captcha) |

## How it works

1. A guest picks a check-in date, number of nights and a location (drop-down). The **number of rooms** drop-down then offers only what can be requested there for those dates: the free non-VIP rooms, capped at the rooms-per-request setting (the real vacancy count is never shown). If none are free it says so. For each room they give one guest: rank (officer ranks of the Army, Navy and Air Force, then Mr / Mrs), full name, photo ID type (Service ID, Aadhaar Card, Driving Licence, Passport, Voter ID) and its number. Unit / organisation, mobile number and a reference are also required. ID numbers are stored encrypted; staff see them in full, exports show only the last 4 characters. The guest gets a **request number** (like `GH1205-ABC234`).
2. The request waits as **pending**. No room is held yet.
3. The Allotment Officer opens it at `/manager`, picks the actual rooms (only rooms free for every night are shown) and **approves**, or **rejects** with a reason. After approving (or rejecting with **No rooms available**) a pop-up shows an editable message with the guest's mobile number, to copy or send by WhatsApp / SMS. The pop-up also has a message for the **location manager** of the allotted rooms; **Send on WhatsApp to guest and manager** opens one WhatsApp chat after another with the text filled in (press Send in each). Managers need their WhatsApp number in Admin > Users. Saving it shows it to the guest online; ticking **Use this wording as the standard** makes it the wording for later guests (also editable in Admin > Settings).
4. On arrival the manager **checks in**; on departure **checks out**. Leaving early frees the rooms from that night.
5. The guest can see the status, the allotted room and any reason under "Check my request" with the request number and mobile number, and can cancel there.

Staff can also make bookings directly at the desk (phone or walk-in). Those are approved at once. The Allotment Officer and admins can block any number of rooms in one desk booking (a whole location for a course or visit); the online limit applies only to the public form.

### Rooms
- The 16 rooms are loaded on the first start (MARATHA Offrs' Mess 12, DOMI 4). Raigarh and Sinhagarh are VIP (Brig & above, allotted by staff only). The list is in `backend/data/rooms.js`.
- After that, rooms are managed in **Admin > Rooms**: rename, add, mark **VIP**, or mark **out of service** (with a note shown on the room board).
- **VIP rooms are never offered online.** Staff allot them on approval or at the desk.
- Two staff approving the same room for the same night at the same moment is impossible: every room-night is a single database record.

### Users and roles
| Role | Username | Can do |
| --- | --- | --- |
| Admin | `admin` (plus any you add) | Everything: users, rooms, settings, reports, and the full activity log of every user |
| Allotment Officer | `allotment` | Approves or rejects requests, allots rooms (VIP included) at every location, changes dates and rooms, cancels, makes desk bookings |
| Location manager | `mgr.maratha`, `mgr.domi` | Sees the bookings and room board of their own location only, checks guests in and out, adds remarks |

- In **Admin > Users**, the button **Create standard accounts** makes the Allotment Officer and one manager per location in one step. Their temporary passwords are shown once (print them); each person must choose their own password at first sign-in at `/manager`.
- A location manager can be given more than one location (Admin > Users > Change).
- **Admin > Activity log** records every sign-in, approval, allotment, check-in, check-out, cancellation, remark, date change, user, room and settings change, and every online request, with who did it, their role, the location and the time. Filter by user, role, location, kind and date, and download it for Excel.
- Online request limits (longest stay, how far ahead, rooms per request, office phone) are in **Admin > Settings**.
- Admin > Dashboard shows occupancy by location and purpose, and downloads all bookings as an Excel-readable CSV.
- Admin > Activity log records sign-ins, approvals, cancellations, room and user changes.

## Run on this computer

Two terminals.

```bash
cd backend
npm install
cp .env.example .env      # fill in DATA_KEY and BOOTSTRAP_ADMIN_PASSWORD
npm start                 # http://localhost:5000
```

```bash
cd frontend
npm install
npm run dev               # http://localhost:5173
```

With `MONGO_URI` empty, the backend runs its own local MongoDB in `backend/.local-db` (delete that folder to start empty).

The first admin signs in at `/admin` as `admin` with the `BOOTSTRAP_ADMIN_PASSWORD`, and must change it at once.

## Put it online

Each service has a free plan. Use accounts that belong to the organisation that will run the site (see Handover below).

### 1. GitHub
The code is in the repository `windflanker/guesthouse` (branch `main`; Render and Cloudflare Pages deploy from it). Secrets are excluded by `.gitignore` (`.env`).

### 2. MongoDB Atlas (database)
1. Create an account at mongodb.com/atlas and a free **M0** cluster (region: Mumbai).
2. Database Access: add a user with a long generated password.
3. Network Access: allow `0.0.0.0/0` (Render's addresses change, so the password is what protects the database).
4. Connect > Drivers: copy the connection string, put the password in, and add the database name `guestrooms` before the `?`.

### 3. Render (backend)
1. New > **Blueprint** > connect the GitHub repository. Render reads `render.yaml`.
2. It asks for one value: `MONGO_URI`, the Atlas connection string.
3. After it deploys, open the service's **Environment** tab and note `BOOTSTRAP_ADMIN_PASSWORD` for the first sign-in.
4. The existing service is `https://guesthouse-backend-5ihg.onrender.com`. On it, set `DATA_KEY` (32+ random characters, never change it later), `BOOTSTRAP_ADMIN_PASSWORD`, `FRONTEND_ORIGIN=https://guesthouse-ccg.pages.dev`, `NODE_ENV=production`, the new `MONGO_URI`, and build command `npm install`, start command `npm start`, root `backend`. The old `JWT_SECRET`, `SEED_SECRET` and `MSG91_*` are no longer used. If Render gave a different one, put it in `frontend/.env.production` and redeploy the website.

Free Render services sleep after 15 minutes without visitors; the next visit then waits 30 to 60 seconds. The Starter plan (about US$7 a month) stays awake. Every push to GitHub redeploys the backend.

### 4. Cloudflare (website)
Cloudflare Pages project `guesthouse-ccg`: root directory `frontend`, build command `npm run build`, output `dist`. It builds with the backend address from `frontend/.env.production`. `public/_redirects` serves the app for `/manager` and `/admin`; `public/_headers` sets the security headers.

The website address must match `FRONTEND_ORIGIN` in `render.yaml` and on Render. If it changes, change it in both places.

Recommended in the Cloudflare dashboard: "Always Use HTTPS", WAF managed rules and Bot Fight Mode. Optional: put `/admin` and `/manager` behind Cloudflare Access, or add your own domain.

## Email (optional)
Off by default; guests check their status on the website. To switch it on, set on Render either `RESEND_API_KEY` + `MAIL_FROM` (works on Render's free plan) or `GMAIL_USER` + `GMAIL_APP_PASSWORD`. `OFFICE_MAIL` receives a note of each new request. Guests who give an email then get notices when their request is received, approved, rejected or cancelled.

## Moving the old bookings across
The new backend must use a **new database name** in `MONGO_URI` (for example `.../officers-guesthouse?...`), not the old one:
the old database's `rooms` collection is in the old format. Then, once, from `backend/`:

```bash
OLD_MONGO_URI=<old connection string> MONGO_URI=<new one> DATA_KEY=<same as Render> node scripts/migrateOld.js           # dry run
OLD_MONGO_URI=<old connection string> MONGO_URI=<new one> DATA_KEY=<same as Render> node scripts/migrateOld.js --apply
```
Old rooms R-101..R-116 map in order to MOM-01..12 and DOM-01..04. Each copied booking gets a new `GH...` request number;
the old `BK-...` number is kept in its staff remarks. The old database is only read.

## Handover
To give full control to the organisation running the guest rooms:
1. **GitHub**: transfer the repository to their account, or add them as owner.
2. **MongoDB Atlas**: invite their email as Organization Owner, then remove yourself.
3. **Render**: create the service from their own Render account (Blueprint), or move it with Render's "Transfer" to their workspace.
4. **Cloudflare**: they deploy the website once from their own Cloudflare account (a Pages project from the repository), and the old copy is deleted. Update `FRONTEND_ORIGIN` on Render to the new address.
5. **Admin account**: they sign in as `admin`, change the password, create their own admin and manager users, then disable the old ones.

Lost the admin password, or the only admin lost their phone? Set `ADMIN_PASSWORD_RESET` (10+ characters) on Render, restart, sign in as `admin` with it, choose a new password and set up the authenticator app again, then remove the variable. When there are two admins, one resets the other's authenticator under Users instead.

## How it is protected
- Every rule (dates, limits, room availability, roles, location limits) is checked on the server.
- Passwords are salted scrypt hashes. A password must be 10+ characters with letters and numbers, and may not contain the username, easily guessed words (password, admin, guest, army, India, place names) or runs like 12345.
- Five wrong passwords from one device block that device for that account for 15 minutes; the owner can still sign in elsewhere, so knowing a username is not enough to lock someone out. Thirty wrong passwords within an hour from any number of addresses lock the account everywhere for 15 minutes. An admin password reset, or disabling and enabling the account, clears both.
- Admins need an authenticator app (TOTP, RFC 6238: Google or Microsoft Authenticator). It is set up with a QR code at the first sign-in; admin pages stay closed until then. After the password comes a 6-digit code; each code works once, wrong codes count towards the same locks as wrong passwords, and five wrong codes in one sign-in start it over. The secret is stored encrypted with `DATA_KEY`. Another admin can reset it for a lost phone, never one's own.
- Sign-in tokens are random, stored only as a keyed hash, expire after 8 hours, and live in the browser tab's session storage.
- The captcha is drawn as shapes, works once and expires in 5 minutes. It guards staff sign-in and the public request form.
- The API accepts browser calls only from `FRONTEND_ORIGIN`, limits request size to 32 KB, and rate-limits requests, status checks, sign-in and captcha per visitor.
- A guest can see a request only with both its number and the mobile number used. Staff remarks are never shown to guests.
- Web links are refused in the text guests type (unit, reference, note, cancel reason), because that text is forwarded to staff on WhatsApp.
- Rate limits, sign-in locks and the activity log use the visitor's real address from Cloudflare's `CF-Connecting-IP` header (Render sits behind Cloudflare, which overwrites any value a visitor sends). Without that header, for example on your own computer, the server falls back to X-Forwarded-For with `TRUST_PROXY_HOPS` (default 1). Set `CLIENT_IP_HEADER` to change the header, or to empty to turn it off.
- The website allows scripts only from itself and may talk only to the API's own address (Content-Security-Policy), cannot be framed, and asks search engines not to index it.
- Run `npm audit` in `backend` and `frontend` every few months and update anything it reports.
