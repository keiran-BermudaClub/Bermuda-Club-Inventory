// Search tests: realistic things staff type, and what should come back.
// Usage: npm run test:search   (Node runs the TypeScript file directly)

import { editDistance, itemSearcher, locationSearcher, wordScore } from "../src/lib/search.ts";

let passed = 0;
let failed = 0;
const check = (cond, label, detail) => {
  if (cond) {
    passed++;
    console.log(`  ✓ ${label}`);
  } else {
    failed++;
    console.log(`  ✗ ${label}${detail ? `\n      ${detail}` : ""}`);
  }
};

const LOCATIONS = [
  { id: "front", name: "Front Area", path: "Front Area", depth: 1 },
  { id: "desk", name: "Front desk", path: "Front Area › Front desk", depth: 2 },
  { id: "c1", name: "Closet 1", path: "Closet 1", depth: 1 },
  { id: "c1back", name: "Back shelf", path: "Closet 1 › Back shelf", depth: 2 },
  { id: "c1left", name: "Left shelf", path: "Closet 1 › Left shelf", depth: 2 },
  { id: "c2", name: "Closet 2", path: "Closet 2", depth: 1 },
  { id: "sim1", name: "Sim 1", path: "Sim 1", depth: 1 },
  { id: "sim1balls", name: "Ball storage", path: "Sim 1 › Ball storage", depth: 2 },
  { id: "sim2", name: "Sim 2", path: "Sim 2", depth: 1 },
  { id: "sim2balls", name: "Ball storage", path: "Sim 2 › Ball storage", depth: 2 },
  { id: "speak", name: "Speakeasy", path: "Speakeasy", depth: 1 },
  { id: "speaksim", name: "Sim", path: "Speakeasy › Sim", depth: 2 },
  { id: "lockers", name: "Locker rooms", path: "Locker rooms", depth: 1 },
];
const pathOf = Object.fromEntries(LOCATIONS.map((l) => [l.id, l.path]));

const ITEMS = [
  { name: "Toilet paper", aliases: ["TP", "loo roll"], category: "Paper Products", places: ["c1back", "lockers"] },
  { name: "Paper towels", aliases: [], category: "Paper Products", places: ["c1left"] },
  { name: "Printer paper", aliases: [], category: "Office Supplies", places: ["desk"] },
  { name: "Tissues", aliases: ["Kleenex"], category: "Paper Products", places: ["c1back"] },
  { name: "Shampoo – lavender", aliases: ["hair wash"], category: "Bathroom Supplies", places: ["c1back", "lockers"] },
  { name: "Conditioner", aliases: [], category: "Bathroom Supplies", places: ["c1back"] },
  { name: "Hand towel", aliases: [], category: "Towels & Linens", places: ["c2", "lockers"] },
  { name: "Golf balls", aliases: [], category: "Golf & Simulator", places: ["sim1balls", "sim2balls"] },
  { name: "Golf tees", aliases: [], category: "Golf & Simulator", places: ["sim1balls"] },
  { name: "Glass cleaner", aliases: ["Windex"], category: "Cleaning Supplies", places: ["c2"] },
  { name: "Disinfecting wipes", aliases: ["Clorox wipes"], category: "Cleaning Supplies", places: ["c2"] },
  { name: "Bermuda Club cap", aliases: ["hat"], category: "Retail Merchandise", places: ["front"], barcode: "012345678905" },
  { name: "Boxes of pens", aliases: [], category: "Office Supplies", places: ["desk"] },
];

const search = itemSearcher(ITEMS, (i) => ({
  name: i.name,
  aliases: i.aliases,
  categoryName: i.category,
  codes: [i.barcode],
  places: i.places.map((id) => ({ locationId: id, path: pathOf[id] })),
}));
const names = (q) => search(q).map((m) => m.item.name);
const first = (q) => names(q)[0];
const findLocations = locationSearcher(LOCATIONS, (l) => ({ id: l.id, name: l.name, fullPath: l.path, depth: l.depth }));
const locIds = (q) => findLocations(q).map((l) => l.id);

console.log("\nBuilding blocks");
check(editDistance("shampoo", "shmapoo", 2) === 1, "swapped letters count as one typo");
check(editDistance("closet", "clost", 1) === 1, "a missing letter is one typo");
check(wordScore("2", "3") === 0 && wordScore("2", "2") === 1, "numbers must match exactly");
check(wordScore("towels", "towel") > 0.9, "plurals match");

console.log("\nFinding items");
check(first("shampoo") === "Shampoo – lavender", "“shampoo” finds Shampoo");
check(first("sham") === "Shampoo – lavender", "half a word works (“sham”)");
check(first("shmapoo") === "Shampoo – lavender", "typos work (“shmapoo”)");
check(first("shampo") === "Shampoo – lavender", "a missing letter works (“shampo”)");
check(names("towles").slice(0, 2).includes("Hand towel"), "“towles” finds Hand towel", names("towles").join(", "));
check(
  names("towels").slice(0, 2).sort().join() === "Hand towel,Paper towels",
  "plural “towels” finds Hand towel and Paper towels",
  names("towels").join(", "),
);
check(first("tp") === "Toilet paper", "nickname “TP” finds Toilet paper");
check(first("kleenx") === "Tissues", "a typo in a nickname works (“kleenx” → Tissues)");
check(first("clorox") === "Disinfecting wipes", "brand nickname “clorox” finds wipes");
check(first("toiletpaper") === "Toilet paper", "no space (“toiletpaper”) still works");
check(first("loo") === "Toilet paper", "part of a nickname (“loo”) works");
check(first("BERMUDA cap") === "Bermuda Club cap", "capitals don't matter");
check(first("012345678905") === "Bermuda Club cap", "a barcode finds the item");
check(first("hat") === "Bermuda Club cap", "nickname “hat” finds the cap");
check(first("boxes") === "Boxes of pens", "“boxes” matches “Boxes”");
const paper = names("paper");
check(
  ["Toilet paper", "Paper towels", "Printer paper"].every((n) => paper.slice(0, 3).includes(n)) && paper.includes("Tissues"),
  "“paper” lists items named paper first, then the Paper Products category",
  paper.join(", "),
);
const cleaning = names("cleaning");
check(cleaning[0] === "Glass cleaner" && cleaning.includes("Disinfecting wipes"), "“cleaning” finds Glass cleaner and the cleaning category", cleaning.join(", "));
check(names("xyzzy").length === 0, "nonsense finds nothing");
check(names("").length === 0 && names("  ").length === 0, "an empty search finds nothing");

console.log("\nItems in a particular place");
const ballsSim2 = search("balls sim 2");
check(
  ballsSim2.length === 1 && ballsSim2[0].item.name === "Golf balls" && ballsSim2[0].matchedPlaces.join() === "sim2balls",
  "“balls sim 2” finds golf balls and points at Sim 2",
  JSON.stringify(ballsSim2.map((m) => [m.item.name, m.matchedPlaces])),
);
check(names("tees sim 2").length === 0, "“tees sim 2” finds nothing (tees are only in Sim 1)");
check(names("closet 2").length === 0, "a place alone lists no items (the place itself is shown instead)", names("closet 2").join(", "));
check(first("shampoo locker") === "Shampoo – lavender", "“shampoo locker” finds shampoo in the locker rooms");

console.log("\nFinding places");
check(locIds("sim 2")[0] === "sim2" && !locIds("sim 2").includes("sim2balls"), "“sim 2” finds Sim 2 itself, not what's inside", locIds("sim 2").join());
check(!locIds("sim 2").includes("sim1") && !locIds("sim 2").includes("speaksim"), "“sim 2” doesn't show Sim 1 or the Speakeasy sim");
check(locIds("sim 2 ball")[0] === "sim2balls", "“sim 2 ball” finds Sim 2 › Ball storage");
check(locIds("back shelf")[0] === "c1back", "“back shelf” finds Closet 1 › Back shelf");
check(locIds("clost 1")[0] === "c1", "typos work for places (“clost 1”)", locIds("clost 1").join());
check(locIds("lockers")[0] === "lockers", "“lockers” finds Locker rooms");
check(locIds("speakeasy")[0] === "speak", "“speakeasy” finds the Speakeasy");

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
