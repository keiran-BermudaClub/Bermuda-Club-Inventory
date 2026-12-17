# Bermuda Club Inventory

A web app for Bermuda Club staff and management to find, count, restock and reorder everything the club owns. It works on phones, tablets and desktops.

- **Plan & architecture:** [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md)
- **Account setup (GitHub, Supabase, Cloudflare):** [docs/SETUP_ACCOUNTS.md](docs/SETUP_ACCOUNTS.md)
- **Live (staging) site:** https://bermuda-club-inventory.keiran-adc.workers.dev

## How changes go live

Pushing to the `main` branch on GitHub does two things automatically:

1. **Cloudflare** rebuilds the app and publishes it to the live site (about 1–2 minutes).
2. **Supabase** applies any new file in `supabase/migrations/` to the database (about 1 minute).

## Tech stack

| Layer | Tool |
|-------|------|
| App | React + TypeScript, built with Vite |
| Styling | Tailwind CSS v4 with Bermuda Club design tokens (`src/index.css`) |
| Data fetching | TanStack Query |
| Database, sign-in, photos | Supabase (PostgreSQL) |
| Hosting | Cloudflare Workers (static assets); security headers in `public/_headers` |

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
| `npm run test:db` | Run every database migration in a throwaway in-memory database and check the security rules |
| `npm run test:search` | Check the "Where is it?" search against realistic searches (typos, nicknames, places) |
| `npm run test:spreadsheets` | Check reading and writing Excel/CSV files, column matching and import planning |
| `npm run test:orders` | Check the weekly order math (Reorder at, Par, on order) and the Amazon links |

On this PC, PowerShell blocks `npm` and `npx` scripts, so type `npm.cmd` / `npx.cmd` instead.

## Project layout

```
docs/              plan, setup guides, brand assets
public/            logo, icons, web-app manifest
src/
  components/      app shell, brand mark, shared UI (buttons, badges, cards)
  lib/             Supabase client, sign-in (auth.tsx), database types, helpers
  pages/           one file per screen
  router.tsx       which URL shows which screen
  index.css        design tokens (colors, fonts) and base styles
supabase/
  migrations/      database changes, applied in filename order
  functions/people server function the People page uses to add accounts and reset passwords
  functions/amazon-link server function that finds the product behind a short a.co link
scripts/test-db.mjs  database rule tests (npm run test:db)
scripts/test-search.mjs  search tests (npm run test:search)
scripts/test-spreadsheets.mjs  spreadsheet, item import and location import tests (npm run test:spreadsheets)
scripts/test-orders.mjs  weekly order and Amazon link tests (npm run test:orders)
```

## Environment variables

| Name | Purpose |
|------|---------|
| `VITE_SUPABASE_URL` | Your Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable (public) key. Safe for the browser. |
| `VITE_APP_ENV` | `local`, `staging` or `production` (shown as a badge outside production) |

Never put the Supabase **secret / service_role key** or the **database password** in any `VITE_` variable. Those would be visible to anyone using the app.
