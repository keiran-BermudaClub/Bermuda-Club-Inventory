// Database rule tests.
// Runs every migration in supabase/migrations against an in-memory Postgres
// (PGlite) with a small stand-in for Supabase's auth schema, then checks the
// security rules, the stock ledger and the location tree.
//
// Usage: npm run test:db

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";

const MIGRATIONS_DIR = join(import.meta.dirname, "..", "supabase", "migrations");

const SUPABASE_STANDIN = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create role supabase_auth_admin nologin;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

  create schema extensions;
  grant usage on schema extensions to anon, authenticated;

  create schema auth;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (
    id uuid primary key,
    email text,
    encrypted_password text,
    last_sign_in_at timestamptz,
    raw_user_meta_data jsonb not null default '{}'::jsonb
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant execute on function auth.uid() to anon, authenticated;

  create schema storage;
  grant usage on schema storage to anon, authenticated;
  create table storage.buckets (
    id text primary key,
    name text not null,
    public boolean not null default false,
    file_size_limit bigint,
    allowed_mime_types text[]
  );
  create table storage.objects (
    id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets (id),
    name text not null,
    owner uuid default auth.uid()
  );
  alter table storage.objects enable row level security;
  grant select, insert, update, delete on storage.objects to authenticated;
  create function storage.foldername(name text) returns text[] language plpgsql as $$
  declare _parts text[];
  begin
    select string_to_array(name, '/') into _parts;
    return _parts[1:array_length(_parts, 1) - 1];
  end
  $$;
  grant execute on function storage.foldername(text) to anon, authenticated;
`;

let passed = 0;
let failed = 0;
const ok = (label) => {
  passed++;
  console.log(`  ✓ ${label}`);
};
const bad = (label, detail) => {
  failed++;
  console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`);
};
const check = (cond, label, detail) => (cond ? ok(label) : bad(label, detail));

async function expectError(fn, pattern, label) {
  try {
    await fn();
    bad(label, "expected an error but it succeeded");
  } catch (e) {
    const re = new RegExp(pattern, "i");
    re.test(e.message) ? ok(label) : bad(label, `wrong error: ${e.message}`);
  }
}

const db = await PGlite.create({ extensions: { pg_trgm } });
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const all = async (sql, params) => (await db.query(sql, params)).rows;

async function as(userId, fn) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [userId ?? ""]);
  await db.exec(userId ? "set role authenticated" : "set role anon");
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
    await db.query(`select set_config('request.jwt.claim.sub', '', false)`);
  }
}

// ---------------------------------------------------------------------
console.log("\nApplying migrations");
await db.exec(SUPABASE_STANDIN);
// The one-time spreadsheet import adds the club's real items, so it runs at the
// end, in its own section, against a database that already has items in it.
const ORDER_GUIDE_IMPORT = "20261216130000_bring_in_order_guide.sql";
const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql") && f !== ORDER_GUIDE_IMPORT).sort();
for (const file of files) {
  try {
    await db.exec(await readFile(join(MIGRATIONS_DIR, file), "utf8"));
    ok(file);
  } catch (e) {
    bad(file, e.message);
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(1);
  }
}

// ---------------------------------------------------------------------
console.log("\nStarting data");
const site = await one(`select id, name from public.sites`);
check(site?.name === "Bermuda Club 2 – Sorrento Valley", "one club site, named Bermuda Club 2 – Sorrento Valley");
const locCount = Number((await one(`select count(*) from public.locations`)).count);
check(locCount === 56, "56 locations loaded", `got ${locCount}`);
const catCount = Number((await one(`select count(*) from public.categories`)).count);
check(catCount === 21, "21 categories loaded", `got ${catCount}`);
const topCab = await one(`select depth, full_path from public.locations where name = 'Top cabinet'`);
check(
  topCab?.depth === 3 && topCab?.full_path === "Front Area › Front desk › Top cabinet",
  "full path and depth are computed",
  JSON.stringify(topCab),
);
const sims = await all(`select full_path from public.locations where name = 'Ball storage' order by full_path`);
check(sims.length === 5, "Ball storage exists in Speakeasy and all 4 sims", `got ${sims.length}`);

// ---------------------------------------------------------------------
console.log("\nPeople and roles");
const ADMIN = "00000000-0000-0000-0000-00000000000a";
const MANAGER = "00000000-0000-0000-0000-00000000000b";
const STAFF = "00000000-0000-0000-0000-00000000000c";
const OUTSIDER = "00000000-0000-0000-0000-00000000000d";
await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'owner@example.com', '{"full_name":"Club Owner"}')`, [ADMIN]);
await db.query(`insert into auth.users (id, email) values ($1, 'manager@example.com'), ($2, 'staff@example.com'), ($3, 'outsider@example.com')`, [MANAGER, STAFF, OUTSIDER]);
const roles = Object.fromEntries((await all(`select id, role, full_name from public.profiles`)).map((r) => [r.id, r]));
check(roles[ADMIN]?.role === "admin" && roles[ADMIN]?.full_name === "Club Owner", "first account becomes admin");
check(roles[STAFF]?.role === "staff" && roles[STAFF]?.full_name === "staff", "later accounts start as staff");
await db.query(`update public.profiles set role = 'manager' where id = $1`, [MANAGER]);
const linked = (await all(`select user_id from public.site_members where site_id = $1`, [site.id])).map((r) => r.user_id);
check(
  [MANAGER, STAFF, OUTSIDER].every((id) => linked.includes(id)) && !linked.includes(ADMIN),
  "with one club, new accounts are linked to it automatically (however they were made)",
  JSON.stringify(linked),
);
// The outsider plays someone who isn't part of this club.
await db.query(`delete from public.site_members where user_id = $1`, [OUTSIDER]);

await as(STAFF, () =>
  expectError(() => db.query(`update public.profiles set role = 'admin' where id = $1`, [STAFF]), "only an admin", "staff cannot promote themselves"),
);
await as(STAFF, async () => {
  await db.query(`update public.profiles set full_name = 'Sam Staff' where id = $1`, [STAFF]);
  ok("staff can edit their own name");
});
await as(STAFF, () => db.query(`update public.profiles set full_name = 'Not Me' where id = $1`, [MANAGER]));
check((await one(`select full_name from public.profiles where id = $1`, [MANAGER])).full_name !== "Not Me", "staff cannot rename someone else");
await as(ADMIN, () => db.query(`update public.profiles set full_name = 'Morgan Manager' where id = $1`, [MANAGER]));
check((await one(`select full_name from public.profiles where id = $1`, [MANAGER])).full_name === "Morgan Manager", "admins can rename anyone");
await as(ADMIN, () =>
  expectError(() => db.query(`update public.profiles set role = 'staff' where id = $1`, [ADMIN]), "only admin", "the last admin cannot be removed"),
);

// ---------------------------------------------------------------------
console.log("\nSite access");
await as(OUTSIDER, async () => {
  const n = (await all(`select id from public.locations`)).length;
  check(n === 0, "someone with no site access sees no locations", `saw ${n}`);
});
await as(STAFF, async () => {
  const n = (await all(`select id from public.locations`)).length;
  check(n === 56, "staff see their club's locations", `saw ${n}`);
});
const site2 = await as(ADMIN, () => one(`insert into public.sites (name) values ('Second Club') returning id`));
await as(ADMIN, () => db.query(`insert into public.locations (site_id, name) values ($1, 'Storage room')`, [site2.id]));
await as(STAFF, async () => {
  const n = (await all(`select id from public.locations where site_id = $1`, [site2.id])).length;
  check(n === 0, "staff cannot see another club's locations", `saw ${n}`);
});
await as(ADMIN, async () => {
  const n = (await all(`select id from public.locations`)).length;
  check(n === 57, "admin sees every club", `saw ${n}`);
});
await as(null, () => expectError(() => db.query(`select * from public.items`), "permission denied", "anonymous visitors are refused"));

// ---------------------------------------------------------------------
console.log("\nCatalog permissions");
await as(STAFF, () =>
  expectError(() => db.query(`insert into public.categories (name) values ('Hack')`), "row-level security", "staff cannot add categories"),
);
await as(MANAGER, () =>
  expectError(() => db.query(`insert into public.categories (name) values ('Nope')`), "row-level security", "managers cannot add categories (admin only)"),
);
const vendor = await as(MANAGER, () => one(`insert into public.vendors (name, account_number) values ('Supply Co', 'ACCT-123') returning id`));
check(Boolean(vendor?.id), "managers can add vendors");
const paper = await one(`select id from public.categories where name = 'Paper Products'`);
const tp = await as(MANAGER, () =>
  one(
    `insert into public.items (name, category_id, unit, order_unit, units_per_order, vendor_id, aliases)
     values ('Toilet paper', $1, 'roll', 'case', 48, $2, array['TP', ' loo roll ', '']) returning id, aliases, search_text`,
    [paper.id, vendor.id],
  ),
);
check(JSON.stringify(tp.aliases) === '["TP","loo roll"]', "aliases are trimmed and blanks dropped", JSON.stringify(tp.aliases));
check(tp.search_text.includes("loo roll"), "search text includes aliases");
await as(MANAGER, () => db.query(`insert into public.item_costs (item_id, unit_cost) values ($1, 0.85)`, [tp.id]));
await as(STAFF, async () => {
  check((await all(`select * from public.items`)).length === 1, "staff can read the item catalog");
  check((await all(`select * from public.item_costs`)).length === 0, "staff cannot see unit costs");
  check((await all(`select * from public.vendors`)).length === 0, "staff cannot see vendor accounts");
  await expectError(() => db.query(`update public.items set name = 'x'`).then((r) => { if (r.affectedRows === 0) throw new Error("row-level security: no rows changed"); }), "row-level security", "staff cannot edit items");
});

// ---------------------------------------------------------------------
console.log("\nStock and the history ledger");
const closet2 = await one(`select id from public.locations where full_path = 'Closet 2'`);
const bathrooms = await one(`select id from public.locations where full_path = 'Bathrooms'`);
const change = (who, type, qty, loc = closet2.id, note = null) =>
  as(who, () => one(`select * from public.record_stock_change($1, $2, $3, $4, $5)`, [tp.id, loc, type, qty, note]));

let s = await change(MANAGER, "initial", 48);
check(Number(s.quantity) === 48, "manager sets the first quantity (48)");
s = await change(STAFF, "take", 6, closet2.id, "Restocked men's room");
check(Number(s.quantity) === 42, "staff take 6 → 42 left");
await expectError(() => change(STAFF, "take", 100), "only 42 roll on hand", "cannot take more than is there");
await expectError(() => change(STAFF, "initial", 10), "only managers", "staff cannot overwrite quantities");
s = await change(STAFF, "count", 40);
check(Number(s.quantity) === 40 && s.last_counted_at, "a count sets the total and the count time");
const countRow = await one(`select quantity_change from public.inventory_transactions where change_type = 'count'`);
check(Number(countRow.quantity_change) === -2, "the count records the difference (−2)");
await expectError(() => change(STAFF, "take", 1, bathrooms.id), "not stocked", "cannot take from a place it isn't stocked");

await as(STAFF, () =>
  expectError(() => db.query(`update public.stock set quantity = 999`), "permission denied", "staff cannot edit stock directly"),
);
await as(STAFF, () =>
  expectError(() => db.query(`insert into public.inventory_transactions (site_id, item_id, location_id, change_type, quantity_change, quantity_before, quantity_after) values ($1, $2, $3, 'add', 1, 0, 1)`, [site.id, tp.id, closet2.id]), "permission denied", "staff cannot write history directly"),
);
await expectError(() => db.query(`update public.inventory_transactions set quantity_after = 0`), "cannot be changed", "history cannot be edited, even by the database owner");
await expectError(() => db.query(`delete from public.inventory_transactions`), "cannot be changed", "history cannot be deleted");

const moveId = await as(MANAGER, () => one(`select public.move_stock($1, $2, $3, 10, 'Bathroom top-up') as id`, [tp.id, closet2.id, bathrooms.id]));
const moved = await all(`select l.full_path, s.quantity from public.stock s join public.locations l on l.id = s.location_id order by l.full_path`);
check(
  JSON.stringify(moved.map((r) => [r.full_path, Number(r.quantity)])) === '[["Bathrooms",10],["Closet 2",30]]',
  "moving 10 leaves 30 in Closet 2 and 10 in Bathrooms",
  JSON.stringify(moved),
);
const pair = await all(`select change_type from public.inventory_transactions where move_group_id = $1 order by change_type`, [moveId.id]);
check(pair.length === 2, "a move writes a linked pair of history entries");

await as(STAFF, async () => {
  const n = (await all(`select id from public.inventory_transactions`)).length;
  check(n === 2, "staff see only their own history entries", `saw ${n}`);
});
await as(MANAGER, async () => {
  const n = (await all(`select id from public.inventory_transactions`)).length;
  check(n === 5, "managers see all history at their club", `saw ${n}`);
});
await as(MANAGER, () =>
  expectError(() => db.query(`select public.remove_item_from_location($1, $2)`, [tp.id, closet2.id]), "still 30", "cannot remove an item from a location that still has some"),
);

// ---------------------------------------------------------------------
console.log("\nLocation tree rules");
const closet1 = await one(`select id from public.locations where full_path = 'Closet 1'`);
let parent = closet1.id;
for (let level = 2; level <= 6; level++) {
  parent = (await as(ADMIN, () => one(`insert into public.locations (site_id, parent_id, name) values ($1, $2, $3) returning id`, [site.id, parent, `Level ${level}`]))).id;
}
ok("locations can nest 6 levels deep");
await as(ADMIN, () =>
  expectError(() => db.query(`insert into public.locations (site_id, parent_id, name) values ($1, $2, 'Level 7')`, [site.id, parent]), "at most 6 levels", "a 7th level is refused"),
);
const gym = await one(`select id from public.locations where full_path = 'Gym'`);
await as(ADMIN, () =>
  expectError(() => db.query(`update public.locations set parent_id = $1 where id = $2`, [gym.id, closet1.id]), "more than 6 levels", "moving a deep branch too deep is refused"),
);
const frontArea = await one(`select id from public.locations where full_path = 'Front Area'`);
const frontDesk = await one(`select id from public.locations where full_path = 'Front Area › Front desk'`);
await as(ADMIN, () =>
  expectError(() => db.query(`update public.locations set parent_id = $1 where id = $2`, [frontDesk.id, frontArea.id]), "own sub-locations", "a location cannot be moved inside itself"),
);
await as(ADMIN, () => db.query(`update public.locations set name = 'Reception' where id = $1`, [frontDesk.id]));
const renamed = await one(`select full_path from public.locations where name = 'Top cabinet'`);
check(renamed.full_path === "Front Area › Reception › Top cabinet", "renaming updates every path inside it", renamed.full_path);
await as(ADMIN, () =>
  expectError(() => db.query(`insert into public.locations (site_id, parent_id, name) values ($1, $2, ' back SHELF ')`, [site.id, closet1.id]), "duplicate key", "two sibling locations cannot share a name"),
);
await as(STAFF, () =>
  expectError(() => db.query(`insert into public.locations (site_id, name) values ($1, 'Staff closet')`, [site.id]), "row-level security", "only admins change the location tree"),
);
await as(ADMIN, () =>
  expectError(() => db.query(`update public.locations set is_archived = true where id = $1`, [closet2.id]), "still holds stock", "a location holding stock cannot be archived"),
);
const offices = await one(`select id from public.locations where full_path = 'Offices'`);
await as(ADMIN, () => db.query(`update public.locations set is_archived = true where id = $1`, [offices.id]));
const archivedKids = Number((await one(`select count(*) from public.locations where parent_id = $1 and is_archived`, [offices.id])).count);
check(archivedKids === 2, "archiving a location archives everything inside it", `got ${archivedKids}`);
const reusable = await as(ADMIN, () => one(`insert into public.locations (site_id, name) values ($1, 'Offices') returning id`, [site.id]));
check(Boolean(reusable?.id), "an archived name can be reused");

// ---------------------------------------------------------------------
console.log("\nLocation editor tools");
const sim4 = await one(`select id from public.locations where full_path = 'Sim 4'`);
const sim5 = await as(ADMIN, () => one(`select * from public.duplicate_location($1, 'Sim 5')`, [sim4.id]));
const sim5Kids = (await all(`select name, full_path, qr_code from public.locations where parent_id = $1 order by sort_order`, [sim5.id]));
check(
  sim5Kids.map((k) => k.name).join(",") === "Ball storage,Golf bag,Desktop,Sim" && sim5Kids[0].full_path === "Sim 5 › Ball storage",
  "copying Sim 4 makes Sim 5 with the same four spots inside",
  sim5Kids.map((k) => k.full_path).join(" | "),
);
const sim4Codes = (await all(`select qr_code from public.locations where parent_id = $1`, [sim4.id])).map((r) => r.qr_code);
check(!sim5Kids.some((k) => sim4Codes.includes(k.qr_code)), "copied locations get their own QR codes");
const deepCopy = await as(ADMIN, () => one(`select * from public.duplicate_location($1, 'Closet 1 copy')`, [closet1.id]));
const deepCount = Number((await one(`select count(*) from public.locations where path_names[1] = 'Closet 1 copy'`)).count);
const srcCount = Number((await one(`select count(*) from public.locations where path_names[1] = 'Closet 1' and not is_archived`)).count);
check(Boolean(deepCopy?.id) && deepCount === srcCount, "copying a 6-level branch copies every level", `copy ${deepCount} vs original ${srcCount}`);
await as(ADMIN, () =>
  expectError(() => db.query(`select public.duplicate_location($1, 'Sim 5')`, [sim4.id]), "duplicate key", "a copy cannot reuse a sibling's name"),
);
await as(STAFF, () =>
  expectError(() => db.query(`select public.duplicate_location($1, 'Sim 6')`, [sim4.id]), "only an admin", "staff cannot copy locations"),
);
const sim4Kids = (await all(`select id, name from public.locations where parent_id = $1 order by sort_order`, [sim4.id]));
await as(ADMIN, () => db.query(`select public.reorder_locations($1)`, [[...sim4Kids].reverse().map((k) => k.id)]));
const reordered = (await all(`select name from public.locations where parent_id = $1 order by sort_order`, [sim4.id])).map((k) => k.name);
check(reordered.join(",") === "Sim,Desktop,Golf bag,Ball storage", "reordering saves the new order", reordered.join(","));
await as(ADMIN, () =>
  expectError(() => db.query(`select public.reorder_locations($1)`, [[sim4.id, sim4Kids[0].id]]), "side by side", "only side-by-side locations reorder together"),
);
const cats = (await all(`select id, name from public.categories order by sort_order`));
await as(ADMIN, () => db.query(`select public.reorder_categories($1)`, [[cats[1].id, cats[0].id]]));
const firstCat = (await one(`select name from public.categories order by sort_order, name limit 1`)).name;
check(firstCat === cats[1].name, "reordering categories saves the new order", firstCat);
await as(MANAGER, () =>
  expectError(() => db.query(`select public.reorder_categories($1)`, [[cats[0].id]]), "only an admin", "managers cannot reorder categories"),
);

// ---------------------------------------------------------------------
console.log("\nItems and photos");
const backShelf = await one(`select id from public.locations where full_path = 'Closet 1 › Back shelf'`);
const shampoo = await as(MANAGER, () =>
  one(
    `select * from public.save_item(p_name => ' Shampoo ', p_site_id => $1, p_unit => 'bottle', p_aliases => array['hair wash'],
       p_unit_cost => 4.5, p_par_level => 6, p_first_location_id => $2, p_first_quantity => 12)`,
    [site.id, backShelf.id],
  ),
);
check(shampoo?.name === "Shampoo", "managers add an item in one step (name is tidied)", JSON.stringify(shampoo?.name));
const shampooStock = await one(`select quantity from public.stock where item_id = $1 and location_id = $2`, [shampoo.id, backShelf.id]);
check(Number(shampooStock?.quantity) === 12, "the new item is placed with its starting count (12)");
const shampooLedger = await one(`select change_type, quantity_after from public.inventory_transactions where item_id = $1`, [shampoo.id]);
check(shampooLedger?.change_type === "initial" && Number(shampooLedger.quantity_after) === 12, "the starting count is written to the history");
const shampooPar = await one(`select par_level from public.item_site_settings where item_id = $1 and site_id = $2`, [shampoo.id, site.id]);
check(Number(shampooPar?.par_level) === 6, "the par level is saved for this club");
const shampooCost = await one(`select unit_cost from public.item_costs where item_id = $1`, [shampoo.id]);
check(Number(shampooCost?.unit_cost) === 4.5, "the unit cost is saved separately");

await as(MANAGER, () =>
  expectError(() => db.query(`select public.save_item(p_name => 'shampoo')`), "items_name_key", "two active items cannot share a name"),
);
await as(STAFF, () =>
  expectError(() => db.query(`select public.save_item(p_name => 'Conditioner')`), "only managers", "staff cannot add items"),
);
await as(MANAGER, () =>
  expectError(
    () => db.query(`select public.save_item(p_name => 'Shampoo', p_id => $1, p_first_location_id => $2)`, [shampoo.id, backShelf.id]),
    "place in a location",
    "an existing item is placed with its own step, not the editor",
  ),
);
await as(MANAGER, () =>
  db.query(`select public.save_item(p_name => 'Shampoo', p_id => $1, p_site_id => $2, p_unit => 'bottle', p_description => '  ')`, [shampoo.id, site.id]),
);
const edited = await one(
  `select i.description, i.aliases, c.unit_cost, s.par_level from public.items i
   left join public.item_costs c on c.item_id = i.id
   left join public.item_site_settings s on s.item_id = i.id
   where i.id = $1`,
  [shampoo.id],
);
check(
  edited.description === null && edited.unit_cost === null && edited.par_level === null && edited.aliases.length === 0,
  "editing saves every field, and blanks clear them",
  JSON.stringify(edited),
);

await as(MANAGER, () =>
  expectError(() => db.query(`update public.items set is_archived = true where id = $1`, [shampoo.id]), "still has stock", "an item with stock on hand cannot be archived"),
);
await as(MANAGER, () => one(`select * from public.record_stock_change($1, $2, 'count', 0)`, [shampoo.id, backShelf.id]));
await as(MANAGER, () => db.query(`update public.items set is_archived = true where id = $1`, [shampoo.id]));
check((await one(`select is_archived from public.items where id = $1`, [shampoo.id])).is_archived, "once counted to zero, the item can be archived");
const again = await as(MANAGER, () => one(`select * from public.save_item(p_name => 'Shampoo')`));
check(Boolean(again?.id), "an archived item's name can be reused");

const bucket = await one(`select public, file_size_limit from storage.buckets where id = 'photos'`);
check(bucket?.public === true && Number(bucket.file_size_limit) === 5242880, "a photos bucket exists (5 MB limit per photo)");
await as(MANAGER, () => db.query(`insert into storage.objects (bucket_id, name) values ('photos', 'items/abc.webp')`));
ok("managers can upload item photos");
await as(STAFF, () =>
  expectError(() => db.query(`insert into storage.objects (bucket_id, name) values ('photos', 'items/staff.webp')`), "row-level security", "staff cannot upload photos (yet)"),
);
await as(MANAGER, () =>
  expectError(() => db.query(`insert into storage.objects (bucket_id, name) values ('photos', 'other/x.webp')`), "row-level security", "photos only go in the items or locations folders"),
);
await as(null, () =>
  expectError(() => db.query(`insert into storage.objects (bucket_id, name) values ('photos', 'items/anon.webp')`), "permission denied", "anonymous visitors cannot upload"),
);

// ---------------------------------------------------------------------
console.log("\nSpreadsheet import");
// Two more of this club's locations (earlier sections rename and move some, so pick any active ones).
const [topCabinet, sim2Balls] = await all(
  `select id from public.locations where site_id = $1 and not is_archived and id <> $2 order by full_path limit 2`,
  [site.id, backShelf.id],
);
const otherClubLoc = await one(`select id from public.locations where site_id = $1`, [site2.id]);
const someCategory = await one(`select id from public.categories order by sort_order limit 1`);
const existingShampoo = await one(`select id, unit from public.items where name = 'Shampoo' and not is_archived`);
const importAs = async (user, siteId, entries) => {
  const row = await as(user, () => one(`select public.import_items($1, $2::jsonb) as r`, [siteId, JSON.stringify(entries)]));
  return typeof row.r === "string" ? JSON.parse(row.r) : row.r;
};
const newEntry = (name, extra = {}) => ({
  existing_item_id: null,
  name,
  category_id: null,
  item_type: "consumable",
  unit: "each",
  aliases: [],
  description: null,
  order_unit: null,
  units_per_order: null,
  vendor_name: null,
  vendor_sku: null,
  purchase_url: null,
  retail_price: null,
  barcode: null,
  notes: null,
  unit_cost: null,
  par_level: null,
  places: [],
  ...extra,
});
const firstImport = [
  newEntry("Beach towel", {
    category_id: someCategory.id,
    unit: "towel",
    aliases: ["pool towel", "big towel"],
    vendor_name: "Island Supply Co",
    unit_cost: 0.85,
    par_level: 24,
    barcode: "0123456789012",
    places: [
      { location_id: backShelf.id, quantity: 48 },
      { location_id: topCabinet.id, quantity: 6 },
    ],
  }),
  newEntry("Golf balls", { item_type: "retail", unit: "sleeve", units_per_order: 12, places: [{ location_id: sim2Balls.id, quantity: 30 }] }),
  // Already in the app: only the new place is added; the unit here is ignored.
  { ...newEntry("Shampoo", { unit: "litre" }), existing_item_id: existingShampoo.id, places: [{ location_id: backShelf.id, quantity: 10 }] },
];
const ledgerBefore = Number((await one(`select count(*) from public.inventory_transactions`)).count);
const firstResult = await importAs(MANAGER, site.id, firstImport);
check(
  firstResult.items === 2 && firstResult.places === 4 && firstResult.vendors === 1,
  "managers import new items, their places and a new vendor in one step",
  JSON.stringify(firstResult),
);
const tpRow = await one(
  `select i.id, i.unit, i.aliases, i.barcode, i.category_id, v.name as vendor, c.unit_cost, s.par_level
   from public.items i left join public.vendors v on v.id = i.vendor_id
   left join public.item_costs c on c.item_id = i.id
   left join public.item_site_settings s on s.item_id = i.id and s.site_id = $1
   where i.name = 'Beach towel'`,
  [site.id],
);
check(
  tpRow?.unit === "towel" && tpRow.aliases.join() === "pool towel,big towel" && tpRow.vendor === "Island Supply Co" && Number(tpRow.unit_cost) === 0.85 &&
    Number(tpRow.par_level) === 24 && tpRow.category_id === someCategory.id && tpRow.barcode === "0123456789012",
  "every detail of an imported item is saved",
  JSON.stringify(tpRow),
);
const tpStock = await all(`select location_id, quantity from public.stock where item_id = $1 order by quantity`, [tpRow.id]);
check(tpStock.length === 2 && Number(tpStock[0].quantity) === 6 && Number(tpStock[1].quantity) === 48, "it's placed in both locations with its counts");
const importLedger = await all(`select change_type, note from public.inventory_transactions order by created_at desc, id desc limit 4`);
check(
  importLedger.every((r) => r.change_type === "initial" && r.note === "Imported from a spreadsheet") &&
    Number((await one(`select count(*) from public.inventory_transactions`)).count) === ledgerBefore + 4,
  "each starting count is in the history, marked as imported",
);
const shampooAfter = await one(`select unit from public.items where id = $1`, [existingShampoo.id]);
const shampooPlaced = await one(`select quantity from public.stock where item_id = $1 and location_id = $2`, [existingShampoo.id, backShelf.id]);
check(shampooAfter.unit === existingShampoo.unit && Number(shampooPlaced?.quantity) === 10, "an item already in the app keeps its details and just gets the new place");

// Importing the same file again: the screen now sees all three as existing items.
const tpId = tpRow.id;
const golfId = (await one(`select id from public.items where name = 'Golf balls'`)).id;
const secondImport = firstImport.map((e) => ({
  ...e,
  existing_item_id: e.existing_item_id ?? (e.name === "Beach towel" ? tpId : golfId),
}));
await as(MANAGER, () => one(`select * from public.record_stock_change($1, $2, 'count', 40)`, [tpId, backShelf.id]));
const ledgerMid = Number((await one(`select count(*) from public.inventory_transactions`)).count);
const secondResult = await importAs(MANAGER, site.id, secondImport);
const tpBackShelf = await one(`select quantity from public.stock where item_id = $1 and location_id = $2`, [tpId, backShelf.id]);
check(
  secondResult.items === 0 && secondResult.places === 0 && secondResult.vendors === 0 &&
    Number((await one(`select count(*) from public.inventory_transactions`)).count) === ledgerMid,
  "importing the same file twice adds nothing the second time",
  JSON.stringify(secondResult),
);
check(Number(tpBackShelf.quantity) === 40, "and never overwrites a count made since (still 40, not 48)");

const itemsBefore = Number((await one(`select count(*) from public.items`)).count);
await expectError(
  () => importAs(MANAGER, site.id, [newEntry("Conditioner"), newEntry("beach TOWEL ")]),
  "already an item called “beach TOWEL”",
  "a new item whose name is taken is refused, naming the item",
);
await expectError(
  () => importAs(MANAGER, site.id, [newEntry("Conditioner"), newEntry("Hand soap", { places: [{ location_id: otherClubLoc.id, quantity: 3 }] })]),
  "Hand soap.*not at this club",
  "a location from another club is refused",
);
check(
  Number((await one(`select count(*) from public.items`)).count) === itemsBefore,
  "a step that fails saves nothing at all (Conditioner was not added)",
);
const vendorCount = Number((await one(`select count(*) from public.vendors`)).count);
const vendorResult = await importAs(MANAGER, site.id, [newEntry("Paper towels", { vendor_name: "  island supply co " })]);
const ptVendor = await one(`select v.name from public.items i join public.vendors v on v.id = i.vendor_id where i.name = 'Paper towels'`);
check(
  vendorResult.vendors === 0 && Number((await one(`select count(*) from public.vendors`)).count) === vendorCount && ptVendor?.name === "Island Supply Co",
  "vendors are matched by name, ignoring capitals and spaces",
);

await expectError(() => importAs(STAFF, site.id, [newEntry("Staff item")]), "only managers", "staff cannot import");
await expectError(() => importAs(MANAGER, site2.id, [newEntry("Elsewhere")]), "do not manage", "managers cannot import into a club they don't manage");
await expectError(
  () => importAs(MANAGER, site.id, Array.from({ length: 501 }, (_, i) => newEntry(`Bulk ${i}`))),
  "at most 500",
  "one step holds at most 500 items",
);
await expectError(() => importAs(null, site.id, [newEntry("Anon item")]), "permission denied", "anonymous visitors cannot import");

// ---------------------------------------------------------------------
console.log("\nLocation import");
const importLocs = async (user, siteId, entries) => {
  const row = await as(user, () => one(`select public.import_locations($1, $2::jsonb) as r`, [siteId, JSON.stringify(entries)]));
  return typeof row.r === "string" ? JSON.parse(row.r) : row.r;
};
const locAt = (path) =>
  one(
    `select id, name, description, sort_order, created_by, depth from public.locations where site_id = $1 and full_path = $2 and not is_archived`,
    [site.id, path],
  );
const topOrderBefore = Number((await one(`select max(sort_order) as m from public.locations where site_id = $1 and parent_id is null`, [site.id])).m);
const treeResult = await importLocs(MANAGER, site.id, [
  { under: null, names: ["Pool house"], description: "By the big pool" },
  { under: null, names: ["Pool house", "Towel cupboard"], description: null },
  { under: gym.id, names: ["Back wall", "Top shelf"], description: "Spare weights" },
]);
check(treeResult.created === 4, "managers can add a whole branch, including the levels in between", JSON.stringify(treeResult));
const poolHouse = await locAt("Pool house");
const gymTopShelf = await locAt("Gym › Back wall › Top shelf");
check(poolHouse?.description === "By the big pool" && poolHouse.created_by === MANAGER, "a new location keeps its description and who added it");
check(Boolean(await locAt("Pool house › Towel cupboard")) && gymTopShelf?.depth === 3, "each path is built under the right parent");
check(
  gymTopShelf?.description === "Spare weights" && (await locAt("Gym › Back wall"))?.description === null,
  "only the location a row names gets its description",
);
check(poolHouse.sort_order > topOrderBefore, "new locations go after the ones already there");

const locsAgain = await importLocs(MANAGER, site.id, [
  { under: null, names: ["pool  HOUSE "], description: "Changed?" },
  { under: null, names: ["Pool house", "towel cupboard"], description: null },
  { under: gym.id, names: ["Back Wall", "Top shelf"], description: null },
]);
check(
  locsAgain.created === 0 && (await locAt("Pool house")).description === "By the big pool",
  "importing again adds nothing and changes nothing (capitals and spaces don't matter)",
  JSON.stringify(locsAgain),
);

const deepest = await one(`select id from public.locations where site_id = $1 and depth = 6 and not is_archived limit 1`, [site.id]);
await expectError(
  () => importLocs(MANAGER, site.id, [{ under: null, names: ["Should not stay"] }, { under: deepest.id, names: ["Level 7"] }]),
  "Couldn't add .*Level 7.*at most 6 levels",
  "a 7th level is refused, naming the location",
);
check(!(await locAt("Should not stay")), "a step that fails saves nothing at all");
await expectError(
  () => importLocs(MANAGER, site.id, [{ under: otherClubLoc.id, names: ["Sneaky"] }]),
  "isn't at this club",
  "a location from another club is refused",
);
await expectError(() => importLocs(MANAGER, site.id, [{ under: null, names: ["  "] }]), "needs a name", "a blank name is refused");
await expectError(
  () => importLocs(MANAGER, site.id, Array.from({ length: 501 }, (_, i) => ({ under: null, names: [`Bulk ${i}`] }))),
  "at most 500",
  "one step holds at most 500 locations",
);
await expectError(() => importLocs(STAFF, site.id, [{ under: null, names: ["Staff shed"] }]), "only managers", "staff cannot import locations");
await expectError(() => importLocs(MANAGER, site2.id, [{ under: null, names: ["Elsewhere"] }]), "do not manage", "managers cannot import into a club they don't manage");
await expectError(() => importLocs(null, site.id, [{ under: null, names: ["Anon shed"] }]), "permission denied", "anonymous visitors cannot import locations");
await as(MANAGER, () =>
  expectError(
    () => db.query(`insert into public.locations (site_id, name) values ($1, 'Manager closet')`, [site.id]),
    "row-level security",
    "managers still can't add locations any other way",
  ),
);
await as(MANAGER, () => db.query(`update public.locations set name = 'Renamed' where id = $1`, [poolHouse.id]));
check((await one(`select name from public.locations where id = $1`, [poolHouse.id])).name === "Pool house", "or rename them");
const adminLocs = await importLocs(ADMIN, site2.id, [{ under: null, names: ["Storage room", "Bin 1"] }]);
check(adminLocs.created === 1, "admins can import at any club (Storage room was already there, so only Bin 1 is new)", JSON.stringify(adminLocs));

// ---------------------------------------------------------------------
console.log("\nWeekly order guide");
const saveItem = (user, args) => {
  const keys = Object.keys(args);
  return as(user, () =>
    one(`select * from public.save_item(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")})`, Object.values(args)),
  );
};
const settingsOf = (itemId) =>
  one(`select par_level::float as reorder_at, restock_to::float as par, on_order_guide from public.item_site_settings where item_id = $1 and site_id = $2`, [itemId, site.id]);
const stockAt = async (itemId, locationId) =>
  Number((await one(`select quantity from public.stock where item_id = $1 and location_id = $2`, [itemId, locationId]))?.quantity ?? 0);
const call = (user, sql, params) => as(user, () => one(sql, params));

const pretzels = await saveItem(MANAGER, {
  p_name: "Pretzels", p_site_id: site.id, p_unit: "tub", p_par_level: 1, p_restock_to: 3, p_on_order_guide: true, p_unit_cost: 27.39,
});
const pretzelSettings = await settingsOf(pretzels.id);
check(
  pretzelSettings.reorder_at === 1 && pretzelSettings.par === 3 && pretzelSettings.on_order_guide === true,
  "Reorder at, Par and the weekly-order switch are saved together",
  JSON.stringify(pretzelSettings),
);
await saveItem(MANAGER, { p_id: pretzels.id, p_name: "Pretzels", p_site_id: site.id, p_unit: "tub", p_par_level: 1, p_unit_cost: 27.39 });
const afterOldPage = await settingsOf(pretzels.id);
check(afterOldPage.par === 3 && afterOldPage.on_order_guide === true, "a page from before the update can't wipe Par or the switch", JSON.stringify(afterOldPage));
await expectError(
  () => saveItem(MANAGER, { p_name: "No par", p_site_id: site.id, p_par_level: 1, p_on_order_guide: true }),
  "need both numbers",
  "weekly items need both Reorder at and Par",
);
await expectError(
  () => saveItem(MANAGER, { p_name: "Upside down", p_site_id: site.id, p_par_level: 5, p_restock_to: 2, p_on_order_guide: false }),
  "can't be less than Reorder at",
  "Par can't be below Reorder at",
);
const rolls = await saveItem(MANAGER, {
  p_name: "Guest rolls", p_site_id: site.id, p_unit: "roll", p_order_unit: "case", p_units_per_order: 12,
  p_par_level: 12, p_restock_to: 36, p_on_order_guide: true, p_unit_cost: 1.5,
});

const count1 = await call(STAFF, `select * from public.start_order_count($1)`, [site.id]);
const count1Again = await call(MANAGER, `select * from public.start_order_count($1)`, [site.id]);
check(count1.id === count1Again.id && count1.started_by === STAFF, "staff can start the count, and everyone joins the same one");
await expectError(() => call(OUTSIDER, `select * from public.start_order_count($1)`, [site.id]), "do not have access", "people from outside the club can't start one");
await call(STAFF, `select * from public.record_stock_change($1, $2, 'count', 0.5, 'Weekly count')`, [pretzels.id, gym.id]);
const counted = await one(
  `select s.last_counted_at >= c.started_at as done, s.quantity::float as quantity from public.stock s, public.order_counts c where s.item_id = $1 and c.id = $2`,
  [pretzels.id, count1.id],
);
check(counted?.done === true && counted.quantity === 0.5, "a first count places the item and ticks it off this week's list");
const count2 = await call(STAFF, `select * from public.start_order_count($1, true)`, [site.id]);
check(
  count2.id !== count1.id && Boolean((await one(`select finished_at from public.order_counts where id = $1`, [count1.id])).finished_at),
  "starting fresh closes the old count",
);

const lines = (list) => JSON.stringify(list);
await expectError(
  () => call(STAFF, `select * from public.place_order($1, $2::jsonb)`, [site.id, lines([{ item_id: pretzels.id, quantity: 2 }])]),
  "only managers",
  "staff cannot place orders",
);
await expectError(() => call(MANAGER, `select * from public.place_order($1, '[]'::jsonb)`, [site.id]), "nothing to order", "an empty order is refused");
await expectError(
  () => call(MANAGER, `select * from public.place_order($1, $2::jsonb)`, [site.id, lines([{ item_id: pretzels.id, quantity: 0 }])]),
  "Enter how many Pretzels",
  "a line with no quantity is refused, naming the item",
);
await expectError(
  () => call(MANAGER, `select * from public.place_order($1, $2::jsonb)`, [site2.id, lines([{ item_id: pretzels.id, quantity: 1 }])]),
  "only managers",
  "managers cannot order for a club they don't manage",
);
const order1 = await call(MANAGER, `select * from public.place_order($1, $2::jsonb)`, [
  site.id,
  lines([{ item_id: pretzels.id, quantity: 3, pack_price: 25 }, { item_id: rolls.id, quantity: 2, pack_price: 18 }]),
]);
const orderLines = await all(
  `select id, item_id, item_name, pack_unit, units_per_pack, quantity::float as quantity from public.purchase_order_lines where order_id = $1`,
  [order1.id],
);
const pretzelLine = orderLines.find((l) => l.item_id === pretzels.id);
const rollLine = orderLines.find((l) => l.item_id === rolls.id);
check(order1.status === "ordered" && orderLines.length === 2 && pretzelLine.pack_unit === "tub", "managers can save what was ordered");
check(rollLine.pack_unit === "case" && rollLine.units_per_pack === 12, "items bought by the case are ordered in cases");
const costOf = async (id) => Number((await one(`select unit_cost from public.item_costs where item_id = $1`, [id])).unit_cost);
check((await costOf(pretzels.id)) === 25 && (await costOf(rolls.id)) === 1.5, "a new price becomes the last price paid; an unchanged one is left alone");
check(Boolean((await one(`select finished_at from public.order_counts where id = $1`, [count2.id])).finished_at), "ordering finishes this week's count");
await as(STAFF, async () => {
  const seen = (await all(`select * from public.purchase_orders`)).length + (await all(`select * from public.purchase_order_lines`)).length;
  check(seen === 0, "staff cannot see orders or their prices");
  check((await all(`select * from public.order_counts`)).length === 2, "staff can see the weekly counts");
});
await as(MANAGER, () =>
  expectError(() => db.query(`update public.purchase_orders set status = 'received'`), "permission denied", "orders can't be edited behind the app's back"),
);
await as(null, () => expectError(() => db.query(`select * from public.purchase_orders`), "permission denied", "anonymous visitors cannot see orders"));
await db.query(`update public.items set name = 'Pretzels, big tub' where id = $1`, [pretzels.id]);
check(
  (await one(`select item_name from public.purchase_order_lines where id = $1`, [pretzelLine.id])).item_name === "Pretzels",
  "renaming an item doesn't rewrite past orders",
);

const receive = (user, orderId, list, close = false, addStock = true) =>
  call(user, `select * from public.receive_order($1, $2::jsonb, $3, $4)`, [orderId, lines(list), close, addStock]);
await expectError(() => receive(STAFF, order1.id, []), "only managers", "staff cannot check in deliveries");
await expectError(() => receive(MANAGER, order1.id, [{ line_id: pretzelLine.id, quantity: 3 }]), "Choose where Pretzels goes", "a delivery needs a place to go");
await expectError(
  () => receive(MANAGER, order1.id, [{ line_id: pretzelLine.id, quantity: 3, location_id: otherClubLoc.id }]),
  "Choose where",
  "a delivery can't go to another club",
);
const part = await receive(MANAGER, order1.id, [{ line_id: pretzelLine.id, quantity: 3, location_id: gym.id }]);
check(part.status === "ordered" && (await stockAt(pretzels.id, gym.id)) === 3.5, "part of an order can arrive; it goes onto the shelf count");
await expectError(() => call(MANAGER, `select * from public.cancel_order($1)`, [order1.id]), "already arrived", "a partly arrived order can't be cancelled");
const whole = await receive(MANAGER, order1.id, [{ line_id: rollLine.id, quantity: 2, location_id: gym.id }]);
check(whole.status === "received" && (await stockAt(rolls.id, gym.id)) === 24, "2 cases of 12 add 24 rolls, and the order closes itself");
check(
  /^Delivery, ordered [A-Z][a-z]{2} \d+$/.test((await one(`select note from public.inventory_transactions where item_id = $1 and change_type = 'receive'`, [rolls.id])).note),
  "deliveries are in the stock history",
);
await expectError(() => receive(MANAGER, order1.id, []), "already closed", "a closed order can't be checked in twice");

const order2 = await call(MANAGER, `select * from public.place_order($1, $2::jsonb)`, [site.id, lines([{ item_id: pretzels.id, quantity: 2 }])]);
const line2 = await one(`select id from public.purchase_order_lines where order_id = $1`, [order2.id]);
const already = await receive(MANAGER, order2.id, [{ line_id: line2.id, quantity: 2 }], false, false);
check(already.status === "received" && (await stockAt(pretzels.id, gym.id)) === 3.5, "a delivery that was already counted isn't added twice");
const order3 = await call(MANAGER, `select * from public.place_order($1, $2::jsonb)`, [site.id, lines([{ item_id: pretzels.id, quantity: 4 }])]);
const line3 = await one(`select id from public.purchase_order_lines where order_id = $1`, [order3.id]);
const short = await receive(MANAGER, order3.id, [{ line_id: line3.id, quantity: 1, location_id: gym.id }], true);
check(short.status === "received" && (await stockAt(pretzels.id, gym.id)) === 4.5, "an order that came short can be closed");
const order4 = await call(MANAGER, `select * from public.place_order($1, $2::jsonb)`, [site.id, lines([{ item_id: pretzels.id, quantity: 4 }])]);
const gone = await call(MANAGER, `select * from public.cancel_order($1)`, [order4.id]);
check(gone.status === "cancelled" && (await stockAt(pretzels.id, gym.id)) === 4.5, "an order can be cancelled, with no change to stock");

await expectError(() => call(STAFF, `select public.retire_item($1)`, [pretzels.id]), "only managers", "staff cannot archive items");
await call(MANAGER, `select public.retire_item($1)`, [pretzels.id]);
const retired = await one(`select is_archived from public.items where id = $1`, [pretzels.id]);
const lastEntry = await one(`select change_type, quantity_after::float as after, note from public.inventory_transactions where item_id = $1 order by id desc limit 1`, [pretzels.id]);
check(
  retired.is_archived && lastEntry.after === 0 && lastEntry.note === "No longer stocked",
  "retiring an item clears what's left (recorded in the history) and archives it",
  JSON.stringify(lastEntry),
);
await importAs(MANAGER, site.id, [{ ...newEntry("Item with par"), par_level: 2, restock_to: 6 }]);
const importedPar = await settingsOf((await one(`select id from public.items where name = 'Item with par'`)).id);
check(importedPar.reorder_at === 2 && importedPar.par === 6 && importedPar.on_order_guide === false, "item imports can set Par too", JSON.stringify(importedPar));

// ---------------------------------------------------------------------
console.log("\nBringing in the order guide spreadsheet");
const almond = await saveItem(MANAGER, { p_name: "Almond Milk Barista Blend", p_site_id: site.id, p_par_level: 0.5, p_notes: "Our own note" });
const importSql = await readFile(join(MIGRATIONS_DIR, ORDER_GUIDE_IMPORT), "utf8");
const guideSize = async () => Number((await one(`select count(*) from public.item_site_settings s join public.items i on i.id = s.item_id where s.on_order_guide and not i.is_archived`)).count);
const guideBefore = await guideSize();
const stockBefore = await one(`select count(*)::int as n, coalesce(sum(quantity), 0)::float as total from public.stock`);
await db.exec(importSql);
check((await guideSize()) === guideBefore + 40, "all 40 items from the 12/14 tab are on the weekly order", `${guideBefore} -> ${await guideSize()}`);
const almondAfter = await one(
  `select i.name, i.notes, i.aliases, i.purchase_url, c.unit_cost::float as cost from public.items i left join public.item_costs c on c.item_id = i.id where i.id = $1`,
  [almond.id],
);
const almondSettings = await settingsOf(almond.id);
check(
  almondAfter.name === "Almond Milk Barista Blend" && almondAfter.notes === "Our own note" && almondAfter.cost === 28.02 &&
    almondAfter.aliases.some((a) => a.startsWith("Califia")) && almondSettings.par === 1 && almondSettings.reorder_at === 0.5,
  "the almond milk already in the app is linked, not added again, and its own note is kept",
  JSON.stringify({ almondAfter, almondSettings }),
);
check(!(await one(`select 1 from public.items where name like 'Califia Farms Almond%'`)), "so there's no second almond milk");
const gold = await one(
  `select i.unit, c.name as category, v.name as vendor, ic.unit_cost::float as cost from public.items i
   join public.categories c on c.id = i.category_id join public.vendors v on v.id = i.vendor_id join public.item_costs ic on ic.item_id = i.id
   where i.name like 'Goldfish%'`,
);
check(gold?.unit === "carton" && gold.category === "Kitchen & Lounge Supplies" && gold.vendor === "Amazon Business" && gold.cost === 7.45, "details come across", JSON.stringify(gold));
const noCategory = await all(
  `select i.name from public.items i join public.vendors v on v.id = i.vendor_id where v.name = 'Amazon Business' and i.category_id is null and i.id <> $1`,
  [almond.id],
);
check(noCategory.length === 0, "every item has a category", JSON.stringify(noCategory));
const goldHistory = await one(
  `select sum(l.quantity)::int as total, count(*)::int as orders, max(o.ordered_at at time zone 'America/New_York')::date::text as last
   from public.purchase_order_lines l join public.purchase_orders o on o.id = l.order_id join public.items i on i.id = l.item_id
   where i.name like 'Goldfish%'`,
);
check(goldHistory.total === 16 && goldHistory.orders === 8 && goldHistory.last === "2026-10-29", "past orders match the sheet: 16 cartons, last on Oct 29", JSON.stringify(goldHistory));
check(
  (await all(`select distinct l.item_name from public.purchase_order_lines l join public.items i on i.id = l.item_id where i.name = 'Fisher mixed nuts'`))[0]?.item_name === "Yupik Mixed Nuts, 2.2 lb",
  "past orders keep the name of what was really bought",
);
const stockAfter = await one(`select count(*)::int as n, coalesce(sum(quantity), 0)::float as total from public.stock`);
check(JSON.stringify(stockBefore) === JSON.stringify(stockAfter), "no stock counts are touched");
const ordersOnce = Number((await one(`select count(*) from public.purchase_orders`)).count);
await db.exec(importSql);
check(
  (await guideSize()) === guideBefore + 40 && Number((await one(`select count(*) from public.purchase_orders`)).count) === ordersOnce,
  "running it twice adds nothing",
);
// ---------------------------------------------------------------------
console.log("\nClub 2's Amazon links");
const linksSql = await readFile(join(MIGRATIONS_DIR, "20261216140000_club_2_amazon_links.sql"), "utf8");
const buyInfo = async (name) =>
  one(`select i.purchase_url as url, c.unit_cost::float as cost from public.items i left join public.item_costs c on c.item_id = i.id where i.name = $1 and not i.is_archived`, [name]);
const productLinks = async () => Number((await one(`select count(*) from public.items where purchase_url ~ '^https://www\\.amazon\\.com/dp/[A-Z0-9]{10}$'`)).count);
const linksBefore = await productLinks();
const AA = "Amazon Basics AA Batteries, 48 ct";
await db.query(`update public.items set purchase_url = 'https://shop.example.com/aa' where name = $1`, [AA]);
await db.query(`insert into public.item_costs (item_id, unit_cost) select id, 20 from public.items where name = 'Tide pods'`);
await db.exec(linksSql);
check((await productLinks()) === linksBefore + 15, "15 items get their product link (the 16th had its own)", `${linksBefore} -> ${await productLinks()}`);
check((await buyInfo(AA)).url === "https://shop.example.com/aa", "a link someone typed is kept");
check((await buyInfo("Almond Milk Barista Blend")).url === "https://www.amazon.com/dp/B01H0EQBAQ", "the almond milk is found under the club's own name for it");
const fisher = await buyInfo("Fisher mixed nuts");
check(fisher.url === "https://www.amazon.com/dp/B089LJB5F5" && fisher.cost === 16.49, "Fisher mixed nuts get a link and a price", JSON.stringify(fisher));
const tide = await buyInfo("Tide pods");
check(tide.url === "https://www.amazon.com/dp/B0BJMV9BXJ" && tide.cost === 20, "a price that's already there is kept", JSON.stringify(tide));
check((await buyInfo("Goldfish Cheddar Crackers, 27.3 oz carton")).cost === 7.45, "other prices don't change");
await db.query(`update public.items set purchase_url = null where name = $1`, [AA]);
await db.exec(linksSql);
check((await productLinks()) === linksBefore + 16, "running it again only fills what's missing", `${await productLinks()}`);
// ---------------------------------------------------------------------
console.log("\nMatching the weekly order to Club 2");
const matchSql = await readFile(join(MIGRATIONS_DIR, "20261216150000_match_weekly_order_to_club_2.sql"), "utf8");
const itemRow = async (name) =>
  one(
    `select i.id, i.unit, i.description, i.notes, i.purchase_url as url, c.unit_cost::float as cost, s.par_level::float as reorder_at, s.restock_to::float as par, s.on_order_guide as weekly
     from public.items i left join public.item_costs c on c.item_id = i.id left join public.item_site_settings s on s.item_id = i.id and s.site_id = $2
     where i.name = $1 and not i.is_archived`,
    [name, site.id],
  );
const importedOrders = () =>
  all(
    `select o.status, o.note, (o.ordered_at at time zone 'America/Los_Angeles')::date::text as day, count(l.id)::int as lines, sum(l.quantity)::float as packs, sum(l.received_quantity)::float as came
     from public.purchase_orders o join public.purchase_order_lines l on l.order_id = o.id where o.is_imported group by o.id order by o.ordered_at`,
  );
const otherOrders = async () => Number((await one(`select count(*) from public.purchase_orders where not is_imported`)).count);
const ownOrders = await otherOrders();
const oldPretzels = await itemRow("Peanut Butter Filled Pretzels, 50 oz tub");
// Things someone changed in the app must survive.
const TWININGS = "Twinings Herbal Tea Variety Pack, 48 bags";
await db.query(`update public.items set name = 'Our own tea' where name = $1`, [TWININGS]);
await db.query(`update public.item_costs set unit_cost = 25 where item_id = (select id from public.items where name = 'Amazon Basics 2-Ply Toilet Paper, 30 Ultra Rolls')`);
await db.query(`update public.items set notes = 'Keep two boxes' where name = 'Paper towels'`);
await db.exec(matchSql);
const pretzels44 = await itemRow("Amazon Fresh Peanut Butter Filled Pretzels, 44 oz");
check(
  pretzels44?.id === oldPretzels.id && pretzels44.cost === 7.66 && pretzels44.url.endsWith("/dp/B076HVVQ9T") && pretzels44.reorder_at === 1 && pretzels44.par === 3,
  "the pretzels become the tub Club 2 buys, keeping their Reorder at and Par",
  JSON.stringify(pretzels44),
);
const bags13 = await itemRow("Amazon Basics 13 Gal Trash Bags, 200 ct");
const cups4 = await itemRow("Vplus 4 oz Souffle Cups, 800-pack");
const coffeeCups = await itemRow("Dixie PerfecTouch 12 oz Coffee Cups, 500 ct");
const paperCase = await itemRow("Amazon Basics Copy Paper, 8.5 x 11, 10-ream case");
check(
  bags13.reorder_at === 2 && bags13.par === 6 && [cups4, coffeeCups, paperCase].every((i) => i.reorder_at === 0.5 && i.par === 1) && paperCase.unit === "case",
  "the four very different pack sizes get new numbers",
  JSON.stringify({ bags13, cups4, coffeeCups, paperCase }),
);
check((await guideSize()) === guideBefore + 36, "36 items stay on the weekly order", `${guideBefore} -> ${await guideSize()}`);
const ink = await itemRow("Canon PG-275 Black Ink Cartridge");
check(ink && ink.weekly === false, "the Canon ink is off the weekly order but still in the app", JSON.stringify(ink));
const ourTea = await itemRow("Our own tea");
check(ourTea.cost === 20.15 && ourTea.weekly === true && !(await itemRow("Taylors of Harrogate Assorted Tea Sampler, 48 ct")), "an item renamed in the app isn't swapped", JSON.stringify(ourTea));
check((await itemRow("Amazon Basics 2-Ply Toilet Paper, 30 Ultra Rolls")).cost === 25 && (await itemRow("Paper towels")).notes === "Keep two boxes", "prices and notes changed in the app are kept");
const goldNow = await itemRow("Goldfish Cheddar Crackers, 27.3 oz carton");
check(goldNow.cost === 7.99 && goldNow.notes === "Avg ~1.7 cartons/week.", "the rest get Club 2's last price and usage", JSON.stringify(goldNow));
const club3Notes = await all(`select name, notes from public.items where notes ~* '(aug|oct 6|nov 2|confirm|check usage|scott)'`);
check(club3Notes.filter((i) => !/^(Canon|Delxo)/.test(i.name)).length === 0, "no notes about Club 3's buying are left on the weekly items", JSON.stringify(club3Notes));
const club2Orders = await importedOrders();
check(
  club2Orders.length === 20 && club2Orders.every((o) => o.note === "From Club 2's Amazon order report") && club2Orders[0].day === "2026-09-07",
  "Club 2's 20 orders replace the imported ones",
  JSON.stringify(club2Orders.map((o) => o.day)),
);
const onItsWay = club2Orders.filter((o) => o.status === "ordered");
check(
  onItsWay.length === 1 && onItsWay[0].day === "2026-12-16" && onItsWay[0].lines === 5 && onItsWay[0].packs === 14 && onItsWay[0].came === 0 &&
    club2Orders.filter((o) => o.status === "received").every((o) => o.came === o.packs),
  "the Dec 16 order is still on its way; the others have arrived",
  JSON.stringify(onItsWay),
);
check((await otherOrders()) === ownOrders, "orders placed in the app are never removed");
check(JSON.stringify(stockAfter) === JSON.stringify(await one(`select count(*)::int as n, coalesce(sum(quantity), 0)::float as total from public.stock`)), "and no stock counts change");
await as(MANAGER, () => db.query(`update public.item_site_settings set on_order_guide = true where item_id = $1 and site_id = $2`, [ink.id, site.id]));
await db.exec(matchSql);
check((await importedOrders()).length === 20 && (await itemRow("Canon PG-275 Black Ink Cartridge")).weekly === true, "running it again changes nothing");
const openImport = await one(`select id from public.purchase_orders where is_imported and status = 'ordered'`);
const openLine = await one(`select id, item_id from public.purchase_order_lines where order_id = $1 and item_id = $2`, [openImport.id, pretzels44.id]);
const shelf = await one(`select id from public.locations where site_id = $1 limit 1`, [site.id]);
await db.query(`update public.purchase_orders set ordered_at = timestamptz '2026-12-17 05:30+00' where id = $1`, [openImport.id]);
await call(MANAGER, `select public.receive_order($1, $2::jsonb)`, [openImport.id, JSON.stringify([{ line_id: openLine.id, quantity: 2, location_id: shelf.id }])]);
const delivery = await one(`select quantity_after::float as after, note from public.inventory_transactions where item_id = $1 order by id desc limit 1`, [pretzels44.id]);
check(delivery.after === 2 && delivery.note === "Delivery, ordered Dec 16", "checking it in adds the stock, dated in Pacific time", JSON.stringify(delivery));
const trailMix = async () => itemRow("Fisher mixed nuts - indulgent");
const plainNuts = await itemRow("Fisher mixed nuts");
await db.exec(await readFile(join(MIGRATIONS_DIR, "20261217120000_trail_mix_par.sql"), "utf8"));
const trail = await trailMix();
check(trail.reorder_at === 4 && trail.par === 8, "the trail mix is Reorder at 4, Par 8", JSON.stringify(trail));
check(JSON.stringify(await itemRow("Fisher mixed nuts")) === JSON.stringify(plainNuts), "the other mixed nuts don't change");
// ---------------------------------------------------------------------
console.log("\nPeople and temporary passwords");
// Statements run outside as() play the part of the people Edge Function
// (server key, no signed-in user) or Supabase's own sign-in service.
const NEWBIE = "00000000-0000-0000-0000-0000000000e1";
const ADMIN2 = "00000000-0000-0000-0000-0000000000e2";
const flagOf = async (id) => (await one(`select must_change_password from public.profiles where id = $1`, [id])).must_change_password;

await db.query(
  `insert into auth.users (id, email, encrypted_password, raw_user_meta_data) values ($1, 'newbie@example.com', 'temporary', '{"full_name":"Nia Newbie"}')`,
  [NEWBIE],
);
check((await flagOf(NEWBIE)) === false, "a new profile starts without the 'choose your password' step");
check(
  !(await one(`select 1 from public.site_members where user_id = $1`, [NEWBIE])),
  "with two clubs, new accounts aren't linked to one automatically (an admin chooses)",
);
await db.query(`update public.profiles set must_change_password = true where id = $1`, [NEWBIE]);
await db.query(`insert into public.site_members (site_id, user_id) values ($1, $2)`, [site.id, NEWBIE]);
check((await flagOf(NEWBIE)) === true, "the server can ask someone to choose their own password");

await as(NEWBIE, () =>
  expectError(
    () => db.query(`update public.profiles set must_change_password = false where id = $1`, [NEWBIE]),
    "only an admin",
    "people can't skip that step by editing their profile",
  ),
);
await as(NEWBIE, () => db.query(`update public.profiles set full_name = 'Nia N.' where id = $1`, [NEWBIE]));
check(
  (await one(`select full_name from public.profiles where id = $1`, [NEWBIE])).full_name === "Nia N." && (await flagOf(NEWBIE)) === true,
  "they can still change their name while the step is waiting",
);
await db.query(`update auth.users set last_sign_in_at = now() where id = $1`, [NEWBIE]);
check((await flagOf(NEWBIE)) === true, "signing in alone doesn't clear the step");
await db.query(`update auth.users set encrypted_password = 'their-own' where id = $1`, [NEWBIE]);
check((await flagOf(NEWBIE)) === false, "choosing a new password clears it");
await as(ADMIN, () => db.query(`update public.profiles set must_change_password = true where id = $1`, [NEWBIE]));
check((await flagOf(NEWBIE)) === true, "admins can turn the step back on");

const people = await as(ADMIN, () => all(`select * from public.list_people()`));
const personRow = (id) => people.find((p) => p.id === id);
const profileCount = Number((await one(`select count(*) from public.profiles`)).count);
check(
  people.length === profileCount && personRow(NEWBIE)?.email === "newbie@example.com" && personRow(NEWBIE)?.full_name === "Nia N.",
  "admins see everyone on the people list, with their email",
  `${people.length} of ${profileCount}`,
);
check(
  String(personRow(NEWBIE)?.site_ids) === site.id && personRow(NEWBIE)?.must_change_password === true,
  "the list shows each person's clubs and whether they still have a temporary password",
  JSON.stringify(personRow(NEWBIE)),
);
check(
  personRow(MANAGER)?.has_history === true && personRow(NEWBIE)?.has_history === false,
  "the list shows who has stock history",
);
await as(MANAGER, () => expectError(() => db.query(`select * from public.list_people()`), "only an admin", "managers can't see the people list"));
await as(STAFF, () => expectError(() => db.query(`select * from public.list_people()`), "only an admin", "staff can't see the people list"));
await as(null, () => expectError(() => db.query(`select * from public.list_people()`), "permission denied", "anonymous visitors can't see it either"));

await as(ADMIN, () =>
  expectError(
    () => db.query(`update public.profiles set is_active = false where id = $1`, [ADMIN]),
    "your own account",
    "admins can't switch off their own account",
  ),
);
await db.query(`insert into auth.users (id, email) values ($1, 'second-admin@example.com')`, [ADMIN2]);
await as(ADMIN, () => db.query(`update public.profiles set role = 'admin' where id = $1`, [ADMIN2]));
await as(ADMIN2, () => db.query(`update public.profiles set is_active = false where id = $1`, [ADMIN]));
check(
  (await one(`select is_active from public.profiles where id = $1`, [ADMIN])).is_active === false,
  "one admin can switch another admin off",
);
await as(ADMIN, () =>
  expectError(() => db.query(`select * from public.list_people()`), "only an admin", "a switched-off admin can't see the people list"),
);
await expectError(
  () => db.query(`update public.profiles set is_active = false where id = $1`, [ADMIN2]),
  "only admin",
  "even the server can't switch off the last working admin",
);
await as(ADMIN2, () => db.query(`update public.profiles set is_active = true where id = $1`, [ADMIN]));
check((await one(`select is_active from public.profiles where id = $1`, [ADMIN])).is_active === true, "and can switch them back on");

await db.query(`delete from auth.users where id = $1`, [NEWBIE]);
check(
  !(await one(`select 1 from public.profiles where id = $1`, [NEWBIE])) &&
    !(await one(`select 1 from public.site_members where user_id = $1`, [NEWBIE])),
  "removing an unused account also removes its profile and club access",
);
await expectError(
  () => db.query(`delete from auth.users where id = $1`, [MANAGER]),
  "inventory_transactions",
  "someone with stock history can't be removed, so their history stays",
);

// ---------------------------------------------------------------------
console.log(`\n${passed} passed, ${failed} failed\n`);
await db.close();
process.exit(failed ? 1 : 0);
