# Bermuda Club Inventory

A web app for Bermuda Club staff and management to find, count, restock and reorder everything the club owns. It works on phones, tablets and desktops.

- **Plan & architecture:** [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md)
- **Account setup (GitHub, Supabase, Cloudflare):** [docs/SETUP_ACCOUNTS.md](docs/SETUP_ACCOUNTS.md)

## Tech stack

| Layer | Tool |
|-------|------|
| App | React + TypeScript, built with Vite |
| Styling | Tailwind CSS v4 with Bermuda Club design tokens (`src/index.css`) |
| Data fetching | TanStack Query |
| Database, sign-in, photos | Supabase (PostgreSQL) |
| Hosting | Cloudflare Pages |

## Run it on this computer

Requires [Node.js](https://nodejs.org) (LTS).

```powershell
npm install
copy .env.example .env.local   # then fill in your Supabase values
npm run dev                    # opens on http://localhost:5173
```

| Command | What it does |
|---------|--------------|
| `npm run dev` | Start the app locally with live reload |
| `npm run build` | Type-check and build the production files into `dist/` |
| `npm run preview` | Serve the built `dist/` folder locally |
| `npm run typecheck` | Check the code for type errors only |

## Project layout

```
docs/              plan, setup guides, brand assets
public/            logo, icons, web-app manifest
src/
  components/      app shell, brand mark, shared UI (buttons, badges, cards)
  lib/             Supabase client, stock-status rules, helpers
  pages/           one file per screen
  router.tsx       which URL shows which screen
  index.css        design tokens (colors, fonts) and base styles
supabase/          database migrations (from Phase 1)
```

## Environment variables

| Name | Purpose |
|------|---------|
| `VITE_SUPABASE_URL` | Your Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable (public) key. Safe for the browser. |
| `VITE_APP_ENV` | `local`, `staging` or `production` (shown as a badge outside production) |

Never put the Supabase **secret / service_role key** or the **database password** in any `VITE_` variable. Those would be visible to anyone using the app.
