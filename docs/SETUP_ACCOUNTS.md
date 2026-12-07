# Account setup guide (Phase 0)

Three free accounts are needed to put the app online. **You create them; I never see your passwords.** Allow about 20–30 minutes in total.

> Websites change their screens from time to time. If anything below looks different from what you see, tell me what's on screen and I'll guide you.

## Before you start

- **Use a club-owned email address** (for example `operations@` or `it@` your club domain), not a personal one. The system should stay with the club if anyone leaves.
- **Save every password in a password manager** (1Password, Bitwarden, or your browser's built-in manager).
- **Turn on two-factor authentication (2FA)** on every account. Each step below shows where.
- Later, add a second trusted admin to each account so you're never locked out.

---

## Step 1: GitHub (stores the code and its history)

1. Go to **github.com/signup** and sign up with the club email. Pick a username such as `bermudaclub-ops`.
2. Turn on 2FA: profile picture → **Settings** → **Password and authentication** → **Enable two-factor authentication**.
3. **Recommended:** create a free **organization** so the code belongs to the club, not a person account:
   profile picture → **Your organizations** → **New organization** → **Free** plan → name it e.g. `bermuda-club`.
4. Create the repository: **+** (top right) → **New repository**
   - Owner: the organization from step 3 (or your account)
   - Name: `bermuda-inventory`
   - Visibility: **Private**
   - Leave **all** "Initialize this repository" options **unchecked** (no README, no .gitignore, no license)
   - Click **Create repository**
5. Copy the repository address (e.g. `https://github.com/bermuda-club/bermuda-inventory`) and **send it to me**.

When I upload the code the first time, a GitHub sign-in window opens on this PC. Sign in there yourself.

---

## Step 2: Supabase (database, sign-in, photos)

1. Go to **supabase.com** → **Start your project** → **Continue with GitHub** and use the GitHub account from Step 1. That's one less password to manage.
2. Create an **organization**: name `Bermuda Club`, plan **Free**.
3. Create a **new project**:
   - Name: `bermuda-inventory`
   - Database password: click **Generate a password**, then **save it in your password manager**. Don't send it to me.
   - Region: **East US (North Virginia)**, the closest to Bermuda.
   - Click **Create new project** and wait about 2 minutes while it sets up.
4. Turn on 2FA: your avatar → **Account preferences** → **Security** (or "Multi-factor authentication").
5. Find the two connection values: **Project Settings → API Keys** (or the **Connect** button at the top of the project):
   - **Project URL**, which looks like `https://abcdefghijkl.supabase.co`
   - **Publishable key**, which starts with `sb_publishable_`
6. **Send me those two values.** They're designed to be public inside the app, so sharing them is safe.

**Never send** the database password or the **secret** key (starts with `sb_secret_`, or labeled `service_role`).

---

## Step 3: Cloudflare (hosting: puts the app on the web)

1. Go to **dash.cloudflare.com/sign-up** and sign up with the club email. Verify the email.
2. Turn on 2FA: avatar → **Profile** → **Authentication** → **Two-Factor Authentication**.
3. That's all for now. We'll connect it to GitHub together in Step 4.

---

## Step 4: First deploy (together, once Steps 1–3 are done)

I'll upload the code to GitHub first, then walk you through this in Cloudflare:

1. **Workers & Pages** → **Create** → **Pages** tab → **Import an existing Git repository** (Connect to Git).
2. Authorize GitHub. When asked, give access to **only** the `bermuda-inventory` repository.
3. Select the repository, then use these settings:
   - Framework preset: **React (Vite)** (or "None")
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Environment variables:
     - `VITE_SUPABASE_URL` = your Project URL
     - `VITE_SUPABASE_PUBLISHABLE_KEY` = your publishable key
     - `VITE_APP_ENV` = `staging`
4. **Save and Deploy.** About a minute later you'll have a private staging link such as `https://bermuda-inventory.pages.dev`.

From then on, every code update deploys automatically.

> **What actually happened (Dec 7, 2026):** Cloudflare now sets new sites up as a **Worker** rather than a Pages project. It works the same way and is still free. The live staging link is **https://bermuda-club-inventory.keiran-adc.workers.dev**. Its settings, including the three `VITE_` variables, are under **Workers & Pages → bermuda-club-inventory → Settings**.

**Later (optional):** a friendly address like `inventory.<your club domain>` (needs access to the domain's DNS settings), and Cloudflare Access to restrict the site to club staff.

---

## Checklist: what to send me

- [ ] GitHub repository address
- [ ] Supabase **Project URL**
- [ ] Supabase **publishable key** (`sb_publishable_…`)

## Never send anyone (including me)

Passwords · the Supabase database password · the Supabase secret / service_role key · 2FA codes
