<img src="brand/bermuda-club-logo.png" alt="Bermuda Club" width="120" />

# Bermuda Club Inventory: Project Plan & Architecture

**Status:** Phase 0 and Phase 1 complete · Phase 2 in progress (2A and 2B done) · 3A Weekly order guide built, with the room-by-room count · updated December 18, 2026
**Purpose:** The reference document for the build. Every phase is built against this plan. When a decision changes, update this file.

---

## Decisions log

| Date | Decision | What it changes |
|------|----------|-----------------|
| Dec 7, 2026 | **Staff use their own phones.** | Each person signs in once on their phone and stays signed in. No shared-device "switch user" screen is needed (Phase 2). |
| Dec 7, 2026 | **More club locations are coming.** | A **site** layer is built in from day one. Each club site has its own location tree and stock. The item catalog, categories and vendors are **shared across clubs**, so a product is defined once. Par levels are set **per site**. People are given access to specific sites; admins see all of them. |
| Dec 7, 2026 | **Retail merchandise is tracked here; speakeasy bar stock is not.** | New item type **Retail** with retail price and barcode, plus a **Sold** stock change. Category *Retail Merchandise* replaces the suggested *Bar & Beverage*. |
| Dec 7, 2026 | **Unit cost is kept out of staff view.** | Costs live in a separate table that only managers and admins can read. |
| Dec 7, 2026 | **Accounts are created by an admin, not by public sign-up.** | Public sign-up is turned off in Supabase. The very first account becomes the admin automatically. |
| Dec 7, 2026 | **Hosted as a Cloudflare Worker, not Pages.** | Cloudflare's current setup flow creates a Worker with static assets. Same cost ($0), same auto-deploy from GitHub. Staging link: https://bermuda-club-inventory.keiran-adc.workers.dev. Security headers are in `public/_headers`. |
| Dec 7, 2026 | **Database changes deploy from GitHub.** | Supabase is connected to the GitHub repository, so a new file in `supabase/migrations` goes live on the database within about a minute of being pushed to `main`. Every change is tested locally first (`npm run test:db`). |
| Dec 7, 2026 | **Photos are shrunk on the phone, then stored in a Supabase "photos" bucket.** | Each photo becomes a ~150–300 KB picture plus a ~15 KB thumbnail, so the free 1 GB holds thousands. Only managers and admins can add or remove photos. Photos are viewable by direct link (long random addresses, never listed anywhere); item photos aren't sensitive, and this keeps them fast and cacheable. Sensitive photos (e.g. issue reports in Phase 2) will use a separate private bucket. |
| Dec 7, 2026 | **No two active items share a name; items with stock on hand can't be archived.** | Avoids "which Shampoo?" confusion in search. Archived names can be reused. Same "count it out first" rule as locations. |
| Dec 7, 2026 | **Search runs on the phone, not in the database.** | The app already loads the club's item list, so searching it on the device gives results instantly as you type and keeps working on patchy Wi-Fi. It forgives typos, plurals and nicknames, and understands places ("balls sim 2"). Comfortable up to a few thousand items; past that, it moves into the database (the indexes for that already exist). Tested with `npm run test:search`. |
| Dec 7, 2026 | **QR labels point to a short code (`/l/VXH6T6`), not the location's name.** | Short codes make simpler QR patterns that scan from further away, and a label keeps working if the location is renamed or moved. Every location already has its code; printing labels comes in Phase 4. |
| Dec 8, 2026 | **Spreadsheets are real Excel files (.xlsx), read and written by the app itself.** | No outside spreadsheet library: the well-known free one is outdated with unfixed security issues, and adding packages is a supply-chain risk. An .xlsx is a zip of small text files, which browsers can unzip and zip. CSV is accepted too. Tested with `npm run test:spreadsheets`. |
| Dec 8, 2026 | **Imports never change items already in the app.** | An import only adds new items and places existing items in new locations. Places an item is already in are skipped, so a later count is never overwritten and importing the same file twice adds nothing. Item imports never create categories (an admin adds those); unknown category names are matched to the closest one for the person to confirm. *(Locations: changed Dec 18, see below.)* |
| Dec 8, 2026 | **Imports are saved inside the database, 100 items at a time.** | Each batch is saved completely or not at all (`import_items`), so a dropped connection can't leave half an item behind. Every starting count is written to the history as "Imported from a spreadsheet". |
| Dec 8, 2026 | **The Manage tab opens on a dashboard.** | Headline numbers (items, running low, out of stock, stock value for managers), what needs attention, recent changes, and items by area and category. Each number links to the matching filtered list. |
| Dec 8, 2026 | **Staff sign in with email + password, like managers.** | Replaces the planned username + PIN. An admin adds each person on the People page with a temporary password; the person chooses their own at first sign-in. A forgotten password is reset by an admin to a new temporary one, so no emails need to be sent. |
| Dec 8, 2026 | **No shared-device "Who's using this?" screen.** | Staff use their own phones (see above), so each person simply stays signed in on their own device. |
| Dec 8, 2026 | **Accounts are created by a small Supabase Edge Function.** | Creating a login needs the database's master key, which must never be in the app or in anyone's hands. The function runs inside Supabase, where that key already lives; the People page asks it to add or reset an account, and it checks that the person asking is an admin. First server-side code in the project; free at this size. |
| Dec 8, 2026 | **Undo adds a reversing entry; nothing is erased.** | Stock history stays permanent. An undone change and its reversal are shown as a pair, marked "undone". |
| Dec 8, 2026 | **Problem-report photos are private.** | Stored in their own bucket; only managers and the person who reported can see them. |
| Dec 8, 2026 | **Phase 2 alerts stay in the app.** | Open problems show on the dashboard and as a badge on the Manage tab. Email alerts arrive with the Phase 3 digest. |
| Dec 8, 2026 | **The installable app doesn't work offline (yet).** | Adding it to the home screen gives the Bermuda icon, opens full-screen and loads faster; updates still arrive automatically. Working without signal stays in Phase 4. |
| Dec 9, 2026 | **People with stock history are switched off, never removed.** | Switching off stops them signing in and keeps everything they recorded. *Remove* only appears for accounts added by mistake that never recorded anything. Temporary passwords are easy word passwords (Coral-Pelican-Sorbet-47), shown once to the admin to pass on. |
| Dec 9, 2026 | **With one club, everyone who isn't an admin works there.** | New accounts are linked to the club automatically, even ones made outside the People page. Use the People page to add people: Supabase's own "Add user" screen skips their name and the "choose your password" step. Someone with no club sees a clear message instead of an empty app. |
| Dec 9, 2026 | **Managers can add locations by spreadsheet, but not change them.** | Managers (at their own clubs) and admins can import locations, including whole trees: Level 1–6 columns or a whole path like *Clubhouse > Closet 1*, with anything missing along the way added. Locations already in the app are never renamed, moved, re-described or archived by an import, and importing twice adds nothing. Renaming, moving and archiving stay admin-only in Manage › Locations. The database function `import_locations` is the only way a manager can add a location. |
| Dec 14, 2026 | **The weekly order guide (3A) is built before 2B.** | It replaces a spreadsheet used every week, so it saves time straight away. |
| Dec 14, 2026 | **"Low at" is now "Reorder at", with "Par" beside it.** | Same words and same math as the order guide: at or below Reorder at, order enough to get back to Par. |
| Dec 14, 2026 | **Amazon orders go through a filled cart, not automatic buying.** | The app fills the cart; a person checks it and pays on Amazon. No Amazon password or payment details are ever in the app. |
| Dec 16, 2026 | **This app is for Bermuda Club 2 – Sorrento Valley.** | The order guide spreadsheet was built from Club 3's Amazon account, so its products, Pars and past orders need matching to what Club 2 buys. |
| Dec 18, 2026 | **The weekly count is a walk-through, one item at a time, room by room and closet by closet.** | Replaces going down the spreadsheet as a checklist. It follows the room order in Manage › Locations. The first count asks where each item is kept (no separate setup screen); after that, every item comes up in its closet. The full list stays as *See the list*. Nothing changes in the database. |
| Dec 18, 2026 | **Item imports add locations that aren't in the app yet.** | A location in the file matches when it's the same words, whatever the capitals, spaces or punctuation ("closet1 > BACK shelf" is Closet 1 › Back shelf), and the end of a path is enough when it's only in one place ("Front desk"). Anything else is added, inside the longest start of its path that exists ("Closet 1 > New bin" goes in Closet 1). The check before importing lists every new location, with "Did you mean…?" when one looks like a typo. A name used in several places (two "Back shelf"s) is never guessed: the person picks. |
| Dec 18, 2026 | **The home screen app has no offline mode (yet).** | Adding it to the home screen gives the Bermuda icon, opens full screen and keeps people signed in; updates still arrive by themselves. Working offline needs extra parts that can serve out-of-date screens, so it waits until it's needed. On iPhones the home screen app signs in once on its own. |

### Phase 1 build steps
Each step ends with something you can use on the live site.

| Step | What you get | Status |
|------|--------------|--------|
| **1A. Database & sign-in** | All Phase 1 tables, security rules and history ledger; your locations and categories pre-loaded; sign-in screen and your admin account | Done (Dec 7) |
| **1B. Locations & categories** | Location tree manager (add, rename, move, reorder, duplicate, archive); categories and vendors | Done (Dec 7) |
| **1C. Items & stock** | Item editor with photo; place items in locations; set quantities | Done (Dec 7) |
| **1D. "Where is it?" search** | Typo-tolerant search; location pages (Location → Category → Item), ready for QR labels | Done (Dec 7) |
| **1E. Dashboard & spreadsheets** | Management dashboard; spreadsheet import for the initial load; export | Done (Dec 8) |

**Phase 1 is complete.**

### Phase 2 build steps
Staff can't use anything until they can sign in, so people come first. 2B–2E are the staff's daily tools. 2F is manager-only and independent, so it comes last.

| Step | What you get | Status |
|------|--------------|--------|
| **2A. People & staff sign-in** | People page for admins: add a person (name, email, role, club, temporary password), change role or club, reset a password, switch an account off (history is kept). First sign-in asks for a new password. | Done (Dec 9) |
| **2B. Staff home & installable app** | Phone-first home: search, the weekly count (with how far it's got), *Your recent activity*, and *Report a problem* (marked "Coming soon" until 2D). "Add to Home Screen" with the Bermuda icon: a card on phones that haven't added it, and the steps under Your account. | Done (Dec 18) |
| **2C. Faster stock changes + Undo** | Quick *Take 1* / *Count* buttons on item and location pages; **Count this shelf** (count everything on a shelf in one screen); Undo for about 10 seconds after each change. | |
| **2D. Problem reports** | Report missing / damaged / misplaced / running out, with an optional photo, from an item, a location or home. Manager queue (open → in progress → resolved); staff see the status of their own reports and what's already reported for an item. | |
| **2E. Full history** | History for each item, location and person; filter by date, person and type of change; download as a spreadsheet. Staff see their own changes, managers see everyone's. | |
| **2F. Equipment details** | For equipment tracked one by one: asset tag (BC-0042), serial number, model, condition, status, warranty, purchase details and a maintenance log with next-due dates. | |

Added along the way: **Location import** (Dec 9). On Manage › Spreadsheets, choose *Locations* to add many locations or whole trees from a spreadsheet. The *Locations template* download lists the club's locations now, one level per column, ready to add to.

### 3A. Weekly order guide (approved Dec 14, built Dec 16)
Replaces the *Bermuda Club Weekly Order Guide* spreadsheet. Built ahead of 2B because it takes over a weekly job straight away. It's the first piece of Phase 3 (reorder list, on order, receiving). Email digests and the per-location "restock from storage" list stay in Phase 3.

**The weekly routine, on an iPad or phone.** The *Running low* tab becomes **Orders**.
1. **Count.** *Start this week's count* lists every item on the weekly order, grouped by where it's kept in walking order (or by section). Each row shows the photo, name, pack size and last week's count, with a big number box and − / ½ / + buttons. Counts save as you go, so you can stop and pick up later, or split the walk with someone. A progress bar shows "32 of 45 counted" and a *What's left* filter. A row says "Order 2" the moment a count is at or below *Reorder at*.
2. **Review.** *This week's order* lists what to buy: quantity (change it if you like), price and total. Items already on order are left out.
3. **Amazon.** *Add all to Amazon cart* opens Amazon with every item and quantity in the cart. Any item without an Amazon product link gets its own *Open on Amazon* button and a tick box.
4. **Mark as ordered.** Saves the order (date, who, items, prices). Those items show *On order* until the box arrives, so they aren't suggested twice.
5. **Arrived.** One tap adds the delivery to each item's usual spot (adjust anything that came short).

**The math is the same as the sheet.** On hand is the total across every spot an item is kept. Order = Par − On hand, rounded up to whole packs, only once On hand is at or below Reorder at, less anything already on order. Est. cost = order × last price paid. *Last ordered* and *usually every 2 weeks* come from real orders.

**Adding and retiring items** happens on the order guide itself. *Add an item* asks for name, pack size, section, where it's kept, Par, Reorder at, price and Amazon link. Tap any item to change its numbers, *Take it off the weekly order*, or *Archive* it if you no longer stock it.

**Who can do what.** Anyone signed in can do the count, so the walk can be handed to staff later. Prices, the order, Amazon, Par and Reorder at are for managers and admins only.

**What changes underneath**
- "Low at" is renamed **Reorder at** everywhere, and **Par** (fill back up to) sits next to it. The database already has a spare field for Par. Counting uses the same *Count* as the rest of the app, so every weekly count is in the history.
- New: an *On the weekly order* switch per item and club; **orders** and **order lines** (planned for Phase 3 already); and a **weekly count** record (started, by whom, finished) so the app knows what's been counted this week.
- Amazon: each item stores its Amazon product link (amazon.com/dp/…). The app reads the product code from the link and builds one link that fills the cart. Amazon blocks testing from the developer's browser, so the first real try is on the iPad. The tick list is the fallback if Amazon ever stops supporting cart links.
- The sheet comes in once:
  - the items from the 12/14 tab, with section, pack size, price, Par, Reorder at and notes, under the vendor *Amazon Business*;
  - the Order History tab, so *Last ordered* and *Usually needed* work from day one.

  Counts aren't brought over, because no spot is recorded for them yet. The first count in the app asks where each item lives.

| Step | What you get | Status |
|------|--------------|--------|
| **3A-1. Par, counts & the order list** | Par and Reorder at on every item; the *On the weekly order* switch; the iPad count walk-through; *This week's order* with quantities and cost; add, change and archive items from the guide. | Done |
| **3A-2. Amazon, ordered & arrived** | Amazon product links and the *Add all to Amazon cart* button; *Mark as ordered*, *On order*, *Arrived*; order history, last ordered and usually needed. | Done. First real try of the Amazon cart still to do |
| **3A-3. Bring in the sheet** | The order guide's items and order history loaded into the app, ready for the first count. | Done |
| **3A-4. Match it to Club 2** | Club name; and from Club 2's own Amazon order report: 20 items changed to the product Club 2 buys, 4 taken off the weekly order, links for all 36 that are left, last prices, and Club 2's 20 orders in place of Club 3's. | Done (Dec 16) |
| **3A-5. Room-by-room walk-through** | *Weekly count* opens on **One at a time**: one item per screen with photo, last count, − / ½ / +, *Still 3*, *None left*, *Skip for now* and *Next*. Items with no closet yet come first and ask where they're kept, once. A "closet done" screen names the next room. *Jump to* splits the walk between people. Skipped and missed items are listed at the end. Counts save in the background; one that fails shows *Try again*. | Done (Dec 18) |

What came in from the sheet: 40 items and 21 past orders. Left out: popcorn packets, popcorn bags and flip flops, and one August order with no day recorded. No price was brought in for the two Fisher nuts and the Tide pods, because the sheet still had the prices of the products they replaced.

Short Amazon links (a.co, what the Amazon app copies) don't show which product they mean, so a small server function, `amazon-link`, follows them to find the product code. It only contacts Amazon's short-link addresses and holds no keys.

---

## 1. Requirements evaluation

Your requirements are clear, realistic, and well scoped for a single club. The five objectives (visibility, location, quantity, low stock, easy access) are a well-understood problem, and the phased order you proposed is sound.

A handful of structural decisions matter more than any feature. Getting these right in Phase 1 avoids rebuilding later:

| # | Decision | Recommendation |
|---|----------|----------------|
| 1 | Can one item live in several places? | **Yes.** Separate the *item* (what it is) from *stock* (how many are at each location). Toilet paper lives in Closet 1 **and** every bathroom. |
| 2 | How are quantity changes stored? | As a **ledger**: every change is a permanent record (who, what, where, when, why), and the current quantity is the running balance. It works like a bank account: a balance plus a statement. This one choice powers history, usage reports, discrepancies, and user tracking. |
| 3 | How do employees keep counts accurate? | Design around **quick counts** ("I see 14 here") as much as "take/add" logging. Nobody logs every roll of toilet paper. Usage is calculated from counts. |
| 4 | Consumables vs. durable assets | One item catalog with a **type** flag. Durable assets can be tracked **as a group** (30 yoga mats) or **individually** (the Dyson vacuum, serial #, repair log). |
| 5 | How do hourly staff sign in? | **Individual accounts with a quick PIN-style sign-in**, so every change is attributed to a person without the friction of passwords. See §6. |

---

## 2. Considerations you may have overlooked

### Data structure
1. **Same item, many locations.** Covered above. The dashboard shows totals; the item page shows the breakdown ("Shampoo: 14 bottles total. Closet 1 › Back shelf: 12, Locker rooms: 2").
2. **"Location → Category → Item" works best as a view, not a storage structure.** If categories lived *inside* locations, you'd have to recreate "Cleaning Supplies" in every closet. Instead, category is a property of the item, and the app still lets you **browse** Location → Category → Item.
3. **Buy in cases, use in units.** Toilet paper is bought by the case (48 rolls) but used by the roll. Each item gets a *unit* (roll) plus an optional *order unit* (case = 48). Receiving "2 cases" adds 96 rolls, and reorder suggestions round up to whole cases.
4. **Two kinds of "low."** *Club-wide low* means reorder from the vendor. *Location low* means the bathroom needs refilling from the back closet. They are different lists for different people (Phase 3).
5. **Repeated location names.** Four sims each have "Ball storage," so the app always shows the full path ("Sim 2 › Ball storage"). A **"duplicate location"** action clones Sim 1's layout into Sims 2–4 in one click.
6. **Search aliases.** Staff will search "TP," "Kleenex," or "Clorox wipes." Each item gets optional nicknames, and search tolerates typos ("shampo").
7. **Archive, don't delete.** Deleting an item or a former employee would erase history. Archived records disappear from daily views but keep their history. Hard delete is admin-only, for mistakes.
8. **Unit cost (optional).** One optional field unlocks spend reports, total inventory value, and an insurance asset register later.

### Day-to-day operations
9. **Per-use logging fails for high-volume items.** Plan for a short count routine (e.g. closing shift counts one area) instead of expecting perfect take/add logging. This is the biggest single factor in whether the data stays trustworthy.
10. **Towels and linens circulate.** They aren't used up; they cycle clean → used → laundry → clean. The standard hospitality approach is to track *clean on-hand* counts against a par per area and to log worn, stained, or missing towels as losses.
11. **"On order" status.** Without it, low-stock alerts keep nagging about items already ordered, or two managers order the same thing. Phase 3 adds ordered → received.
12. **Receiving deliveries.** When a box arrives, staff check it in against what was ordered. That adds the stock and closes the order (Phase 3).
13. **The initial data load is the biggest project risk.** Expect several hundred items. Plan a spreadsheet import, a fast "add item with photo" flow on a phone, and a 1–2 week rollout taking one area per day.
14. **Process ownership.** Software won't count shelves by itself. Assign areas to roles (e.g. front desk counts Front Area on Mondays).
15. **Accounts owned by the club, not a person.** Create every service account (Supabase, GitHub, hosting, email) under a club-controlled email address with two-factor authentication, and keep a second admin, so the system doesn't leave with an employee.

### Scope & compliance
16. **Missing categories:** *Golf & Simulator* (balls, tees, gloves, hitting mats, screens, projector bulbs), *Bar & Beverage* (speakeasy), *Laundry Supplies* (detergent, softener). Also note that "Speakeasy › bar" appears twice in the draft list.
17. **Retail merchandise and bar stock are different.** Merchandise sold to members is normally tracked in the point-of-sale system (cost, price, sales). Proposed default: bar supplies tracked by bottle/case here; retail-for-sale stays in the POS.
18. **Chemical safety data sheets.** Pool, cold plunge, and cleaning chemicals require Safety Data Sheets that staff can access (OSHA Hazard Communication). Attaching the SDS PDF to the item page puts it one tap away. Expiry dates for first-aid supplies and chemicals come in Phase 4.
19. **Spotty Wi-Fi** in back closets and locker rooms. Phase 1 makes failed saves obvious and retryable. Full offline mode is a Phase 4 option.
20. **Backups.** Supabase's free plan doesn't include restorable automatic backups. Plan to move to Pro (~$25/mo) at go-live, plus a weekly spreadsheet export as a belt-and-braces copy.
21. **More than one club?** If a second location is possible, a "site" layer is cheap to add now and painful to retrofit later.

---

## 3. Technology stack

### Recommendation

| Layer | Choice | Why |
|-------|--------|-----|
| App (what people see) | **React + TypeScript**, built with Vite, styled with Tailwind CSS | The most widely used web stack, with the largest pool of developers if you ever hire help. TypeScript catches mistakes before they reach staff. |
| Mobile | **Installable web app (PWA)** | One app for phones, tablets, and desktops. Staff "Add to Home Screen" and it opens like a native app. No App Store and no developer fees. Supports camera (photos, QR). |
| Database, logins, photos | **Supabase** (hosted PostgreSQL) | A real relational database, built-in logins, photo storage, scheduled jobs, and server functions for email in one service. Permissions are enforced *inside the database*. Has a spreadsheet-like admin view as a safety net. |
| Hosting | **Cloudflare Pages** | Free and permits commercial use. Auto-deploys when code changes. |
| Email (Phase 3) | **Resend** | Free tier covers daily digests easily. Needs a DNS record on your domain. |
| Code storage | **GitHub** (private repo) | Free, with version history of every change. |
| Address | e.g. `inventory.bermudaclubs.com` | Free if you control the domain's DNS. |

### Costs
Based on published pricing as I know it; I'll re-verify before you sign up for anything.

| Service | During build | In production | Notes |
|---------|-------------|---------------|-------|
| Supabase | $0 | **$25/mo recommended** | Free: 500 MB database (plenty), 1 GB photos (~5,000 compressed photos), pauses after 7 days without use, no restorable backups. Pro removes pausing and adds daily backups. |
| Cloudflare Pages | $0 | $0 | |
| GitHub | $0 | $0 | |
| Resend | $0 | $0 | Free tier ~3,000 emails/month. |
| **Total** | **$0** | **~$25/mo** (or $0 if you accept the free-tier limits) | No per-user fees: add as many staff as you like. |

### Alternatives considered

| Option | Verdict |
|--------|---------|
| **Buy instead of build** (Sortly, inFlow, etc.) | Honest consultant note: these cover ~80% of this out of the box (nested locations, QR labels, alerts). Tradeoffs: per-user monthly pricing (typically tens to low hundreds of dollars/mo), a generic look, and no club-specific workflows (towel pars, sims, SDS, your categories). Building wins on fit, brand, data ownership, and running cost, but someone has to maintain it. |
| Google Sheets / AppSheet | Fast and cheap, but this is exactly the spreadsheet feel you want to avoid. Weak permissions and history. |
| Next.js on Vercel | Excellent tech, but Vercel's free plan is for non-commercial use, so a business would pay ~$20/mo per developer seat. Gains nothing we need. |
| Firebase | Comparable free tier, but its document database is a poorer fit for relational inventory data and reporting. |
| Self-hosted server (VPS, PocketBase) | Cheapest at scale, but you own security patches, uptime, and backups. Not worth it for one club. |

**Why no custom server?** The app talks directly to Supabase, and the database enforces who can do what. With no server to rent, patch, or monitor, the remaining moving parts are the app files and the database.

---

## 4. Database structure

The diagram shows how tables relate; field lists follow below.

```
locations (tree, ≤ 6 levels) ──┐
                               ├──< stock (item × location → quantity) >── items ── categories
                               │                                             │   └─ vendors
                               └──< inventory_transactions (ledger) >────────┘
items ──< assets (individually tagged durables) ──< maintenance_records
issue_reports → item / asset / location
profiles (people + roles) → stamped on every change
```

### Phase 1 tables

**`profiles`**: one row per person who uses the system.
| Field | Notes |
|-------|-------|
| id | Linked to their login |
| full_name, display_name | |
| role | `admin` · `manager` · `staff` |
| is_active | Deactivate leavers; their history stays |
| created_at | |

**`locations`**: the place tree.
| Field | Notes |
|-------|-------|
| id, name, description | |
| parent_id | Empty = top level (e.g. "Front Area") |
| depth | 1–6, enforced by the database |
| full_path | Kept up to date automatically: "Front Area › Front Desk › Top Cabinet" |
| sort_order | Your preferred display order |
| qr_code | Short unique code used in the location's QR link |
| photo | Optional: a photo of the closet helps new staff |
| is_archived, created_at, updated_at | |

**`categories`**: id, name, description, icon, sort_order, is_archived.

**`vendors`**: id, name, website, contact name, email, phone, account number, notes, is_archived.

**`items`**: the catalog (what something *is*).
| Field | Notes |
|-------|-------|
| id, name | Required |
| category_id | |
| item_type | `consumable` · `asset` |
| asset_tracking | For assets: `group` (count only) · `individual` (each tagged) |
| aliases | Search nicknames: "TP, loo roll" |
| unit | each, bottle, roll, box, pair… |
| order_unit, units_per_order | e.g. case, 48 |
| par_level | Minimum before alert, club-wide. Empty = no alert |
| restock_to | Ideal quantity after reordering |
| is_reordered | Off for items you don't rebuy |
| vendor_id, vendor_sku, purchase_url | Reorder links |
| unit_cost | Optional, visible to managers only |
| photo, notes | |
| is_archived, created_at, updated_at, updated_by | |

**`stock`**: how many of an item are at a location.
| Field | Notes |
|-------|-------|
| item_id + location_id | Unique pair |
| quantity | Current balance, only changed via the ledger |
| location_par | Optional: e.g. each bathroom keeps 6 rolls (used in Phase 3) |
| last_counted_at, updated_at, updated_by | |

**`inventory_transactions`**: the permanent ledger.
| Field | Notes |
|-------|-------|
| id, item_id, location_id | |
| type | `initial` · `take` · `add` · `receive` · `count` · `move_out` · `move_in` · `damaged` · `lost` · `found` · `correction` |
| quantity_change, quantity_before, quantity_after | `count` records the difference automatically, which becomes a *discrepancy* when large |
| note | Why |
| user_id, created_at | Who and when |
| move_group_id | Links the two halves of a move |
| purchase_order_line_id, audit_id | Filled in by Phases 3–4 |

Rule: ledger rows are never edited or deleted. A mistake is fixed with a `correction` entry, so the history always explains itself.

### Phase 2 tables
- **`assets`**: id, item_id, asset_tag (e.g. BC-0042), serial_number, model, location_id, condition (excellent / good / fair / poor / out of service), status (in service / in repair / missing / retired), purchase_date, purchase_price, vendor_id, warranty_expires, photo, notes.
- **`maintenance_records`**: asset_id, date, type (inspection / service / repair / cleaning), description, cost, performed_by, next_due, created_by.
- **`issue_reports`**: type (missing / damaged / misplaced / running out / other), item / asset / location, description, photo, status (open / in progress / resolved / dismissed), reported_by/at, resolved_by/at, resolution_note.

### Phase 3 tables
- **`purchase_orders`**: vendor, status (draft / ordered / partly received / received / cancelled), ordered_by/at, expected date, order reference, notes.
- **`purchase_order_lines`**: item, quantity ordered (in order units), quantity received, unit cost.
- **`notification_settings`** and **`notification_log`**: who gets which alerts, and what was already sent, to prevent repeat nagging.

### Phase 4 tables
- **`audits`** and **`audit_counts`**: a scoped count (e.g. "Closet 1, Dec 15") storing expected vs. counted per item, variance, and approval.
- **`attachments`**: SDS sheets, manuals, receipts, and warranties linked to items or assets.

### Rules the database enforces (not just the screens)
- Locations: at most 6 levels deep, and no location can sit inside itself.
- A location still holding stock can't be archived until the items are moved.
- Quantities change **only** through one database function that writes the ledger row and updates stock together, so they can never disagree.
- Quantities can't go below zero. The app prompts for a count instead.
- Every change is stamped with who and when.

### Search
PostgreSQL full-text search plus typo tolerance (trigram matching) across item name, aliases, category, and location path. Results answer "where is it?" directly: item, photo, and each location with its quantity.

---

## 5. Application architecture

```
 Phones · Tablets · Desktops  (browser, or installed to home screen)
                 │  HTTPS
                 ▼
   Bermuda Inventory web app (React)  ── hosted on Cloudflare Pages
                 │  signed-in user's secure token
                 ▼
 ┌─────────────────────── Supabase ───────────────────────┐
 │  Auth ........ sign-in, roles                          │
 │  PostgreSQL .. all data + permission rules + ledger    │
 │  Storage ..... item, location & issue photos           │
 │  Scheduler ... daily low-stock check (Phase 3)         │
 │  Functions ... emails, digests (Phase 3) ──────────────┼──► Resend (email)
 └────────────────────────────────────────────────────────┘
```

### One app, two experiences
Both experiences share one codebase and one login; navigation adapts to the person's role.

**Staff (designed for phones first)**
- **Home:** a large "What are you looking for?" search box, with tiles for *Scan QR*, *Running low*, *Report a problem*, and *My recent activity*.
- **Item page:** photo, every location with its quantity, and big buttons: **Take · Add · Count · Move · Report**.
- **Location page** (the QR code target): everything stored there, grouped by category, with "Count this shelf."
- **Running low:** what needs restocking from storage.
- **Report a problem:** type, item/location, note, optional photo.

**Management (designed for desktop, works on tablets)**
- **Dashboard:** items below par, out of stock, open issues, recent activity, stock by location and by category.
- **Inventory table:** filter by location, category, type, or status; sort; search; export to spreadsheet.
- **Item editor:** all fields, photo, links, par levels.
- **Locations:** a tree view with add, rename, move, reorder, duplicate, and archive.
- **Categories, Vendors, Users & roles, Settings.**
- **Activity log:** filter by person, item, location, or date.
- **Discrepancies & issues:** review and resolve.
- **Reorder list** (Phase 3): grouped by vendor, with purchase links and suggested quantities.

### QR codes are free if links are designed now
Every location gets a permanent short link such as `/l/K7Q2`. A QR code is just that link printed on a label, so **any phone camera** opens the right shelf without a special scanner. Phase 4 adds printable label sheets and an in-app scanner; the groundwork is laid in Phase 1.

### Project layout
```
bermuda-inventory/
  supabase/migrations/   database structure, versioned step by step
  supabase/functions/    email + scheduled jobs (Phase 3)
  src/features/          items, locations, stock, search, issues, reports, admin
  src/components/        shared design system (buttons, tables, badges…)
  docs/                  this plan, setup guide, staff quick-start
```

---

## 6. Employee access & permissions

### Roles
| Capability | Staff | Manager | Admin (you) |
|-----------|:----:|:------:|:----------:|
| Search; see items, locations, quantities | ✓ | ✓ | ✓ |
| Take / Add / Count / Move stock | ✓ | ✓ | ✓ |
| Receive deliveries | ✓ | ✓ | ✓ |
| Report missing / damaged / misplaced | ✓ | ✓ | ✓ |
| See what's running low | ✓ | ✓ | ✓ |
| See own activity | ✓ | ✓ | ✓ |
| See everyone's activity, reports, discrepancies | | ✓ | ✓ |
| Resolve issues; approve count discrepancies | | ✓ | ✓ |
| Add / edit items, par levels, vendors, purchase links | | ✓ | ✓ |
| See costs and spend | | ✓ | ✓ |
| Manage locations & categories | | | ✓ |
| Manage users & roles, settings | | | ✓ |
| Permanently delete anything | | | ✓ |

These rules are enforced **in the database** (Supabase "row-level security"), not just by hiding buttons. A tech-savvy user can't get around them.

### Sign-in options
| Option | Verdict |
|--------|---------|
| A. Email + password for everyone | Standard, but hourly staff forget passwords, and not everyone wants to use a personal email. |
| **B. Individual accounts, quick sign-in (recommended)** | Managers and admins use email + password. Staff are added by name (no email needed) and sign in with a username and 6-digit PIN. Devices stay signed in. On shared club devices there's a POS-style **"Who's using this?"** screen: tap your name, enter your PIN. Repeated wrong PINs lock the account temporarily. |
| C. One shared "staff" login | Not recommended: it defeats activity tracking, one of your core goals. |

**Decided Dec 8, 2026: option A for everyone.** Staff use their own phones and stay signed in, so a password is only typed on a new phone. Admins create accounts on the People page (Phase 2A) with a temporary password, and the person picks their own at first sign-in. The shared-device screen isn't needed.

---

## 7. Phased build plan

Each phase ends with a working, deployed app that you test with real data before the next phase begins.

### Phase 0: Setup
- Install developer tools on this PC (Node.js, Git).
- Create club-owned accounts: GitHub, Supabase, Cloudflare. I walk you through each step; you hold the passwords.
- Project skeleton, Bermuda design theme, and a first deploy to a private staging link.

### Phase 1: Core inventory
- Sign-in with roles (admin / manager / staff).
- Location tree up to 6 levels: add, rename, move, reorder, duplicate, archive. Pre-loaded with your list.
- Categories and vendors: add, edit, archive. Pre-loaded with your categories plus the suggested additions.
- Items with all fields, photo from phone camera or computer, consumable vs. asset.
- Per-location quantities, recorded in the ledger from day one, so history starts immediately.
- **"Where is it?" search** with typo tolerance and aliases.
- Location browser (Location → Category → Item), which becomes the QR target later.
- Management dashboard: totals by location and category, low-stock badges, recent changes.
- Spreadsheet import (for the initial load) and export.

**Done when:** your real inventory is loaded and anyone can find any item in under 10 seconds.

### Phase 2: Employee workflows & history
- People page: add staff with email + temporary password, set role and club, reset passwords, switch accounts off.
- Staff home screen designed for phones; installable to the home screen.
- Take / Add / Count / Move in two taps, "Count this shelf", and a short undo window.
- Report missing / damaged / misplaced with a photo; manager issue queue.
- Activity history per item, location, and person.
- Asset details: condition, serial number, warranty, maintenance log.

**Done when:** every staff member is signed in on their own phone and uses the app for counts and problem reports instead of texts and paper.

### Phase 3: Par levels, alerts & reordering
- Club-wide par and restock-to per item, plus optional per-location par.
- Two lists: **Restock from storage** (location low) and **Reorder from vendor** (club-wide low).
- Reorder list grouped by vendor, with purchase links and suggested quantity rounded to cases.
- Mark ordered → on order → receive delivery (adds stock automatically).
- Daily or weekly email digest to management, with no repeat nagging. Items marked "not reordered" are excluded.

### Phase 4: QR codes, audits, reporting & automation
- Printable QR label sheets for locations and asset tags; in-app scanner.
- Audits / cycle counts: expected vs. counted, variance review and approval.
- Reports: usage over time, spend by category and vendor, shrinkage, inventory value.
- Expiry tracking, SDS and manual attachments, maintenance reminders.
- Optional: offline mode, multi-site.

---

## 8. Design direction

Drawn from the Bermuda Club logo: pink golf ball, turf green-teal, script "Club." The goal is refined and resort-like, never warehouse-like.

| Role | Color | Use |
|------|-------|-----|
| Bermuda Pink | `#F283A5` | Signature accent: logo, active navigation, highlights |
| Pink Blush | `#FCE8EF` | Soft backgrounds, selected rows |
| Bermuda Teal | `#63B9B1` | Secondary accent, "in stock" indicators |
| Deep Lagoon | `#1E5E59` | Primary buttons, headers, links (7.5:1 contrast on white) |
| Pink Sand | `#FBF7F3` | Page background |
| Ink | `#1F2A30` | Body text |

**Accessibility notes**
- The logo pink and teal are too light for text on white (~2.4:1 contrast), so they're used as accents, never for words. Text and buttons use Deep Lagoon and Ink.
- Stock status always pairs **color + icon + word**: **In stock** (teal ●), **Low** (amber ▲ `#B7791F`), **Out** (red ■ `#B42318`). Brand pink is never used for warnings, so "pink" never reads as "problem."

**Typography:** an elegant serif for headings (e.g. Cormorant Garamond) and a highly legible sans-serif for the interface and tables (Inter), with aligned numerals for quantities. Both are free Google Fonts.

**Feel:** generous white space, soft card surfaces, thin dividers, and the logo top-left. Minimal shadows and no gimmicky animation. Tap targets of at least 44 px for staff on phones.

---

## 9. Open questions (current)
The original four questions are answered (see the decisions log). Still to settle, before step 2F:
1. Which equipment should be tracked one by one (e.g. the Dyson vacuum, sim projectors, sauna heater, gym machines), and does the club already use asset tags?
