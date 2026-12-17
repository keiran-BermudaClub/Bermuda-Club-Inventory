// Tests for the weekly order guide's math and Amazon links (src/lib/weeklyOrder.ts).
//
// Usage: npm run test:orders

import {
  amazonCartUrl,
  amazonCode,
  findLink,
  isAmazonLink,
  isAmazonShareLink,
  orderDates,
  packsToOrder,
  unitsOnOrder,
  usuallyEvery,
} from "../src/lib/weeklyOrder.ts";

let passed = 0;
let failed = 0;
function check(actual, expected, label) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    passed++;
    console.log(`  ✓ ${label}`);
  } else {
    failed++;
    console.log(`  ✗ ${label}\n      got ${a}, expected ${e}`);
  }
}

console.log("\nHow many to order (Par 4, Reorder at 2, like the Goldfish)");
const goldfish = { reorderAt: 2, restockTo: 4 };
check(packsToOrder({ ...goldfish, onHand: 1 }), 3, "counted 1 → order 3 (the sheet's own example)");
check(packsToOrder({ ...goldfish, onHand: 3 }), 0, "counted 3 → skip it this week");
check(packsToOrder({ ...goldfish, onHand: 2 }), 2, "exactly at Reorder at → order");
check(packsToOrder({ ...goldfish, onHand: 0 }), 4, "none left → order all of Par");
check(packsToOrder({ onHand: 0.5, reorderAt: 1, restockTo: 2 }), 2, "half a box left → rounds up to whole boxes");
check(packsToOrder({ onHand: 0.5, reorderAt: 0.5, restockTo: 1 }), 1, "half a box at Reorder at 0.5 → 1 box");
check(packsToOrder({ onHand: 0, reorderAt: 0, restockTo: 1 }), 1, "Reorder at 0 means only when it runs out");
check(packsToOrder({ onHand: 0.5, reorderAt: 0, restockTo: 1 }), 0, "…so half a pack left is fine");
check(packsToOrder({ ...goldfish, onHand: 1, onOrder: 3 }), 0, "already on its way → not suggested twice");
check(packsToOrder({ ...goldfish, onHand: 0, onOrder: 1 }), 3, "only the rest is suggested when some are on the way");
check(packsToOrder({ onHand: 10, reorderAt: 12, restockTo: 36, perPack: 12 }), 3, "bought by the case of 12 → whole cases");
check(packsToOrder({ onHand: 0.9, reorderAt: 1, restockTo: 2.9 }), 2, "no rounding slips");
check(packsToOrder({ onHand: 0, reorderAt: null, restockTo: 4 }), 0, "no Reorder at set → nothing suggested");
check(packsToOrder({ onHand: 0, reorderAt: 2, restockTo: null }), 0, "no Par set → nothing suggested");

console.log("\nWhat past orders say");
const order = (status, date, lines) => ({
  status,
  ordered_at: `${date}T16:00:00Z`,
  lines: lines.map(([item_id, quantity, received_quantity = 0, units_per_pack = 1]) => ({ item_id, quantity, received_quantity, units_per_pack })),
});
const orders = [
  order("ordered", "2026-12-14", [["a", 3], ["b", 2, 1, 12]]),
  order("ordered", "2026-12-10", [["a", 1]]),
  order("received", "2026-11-30", [["a", 5, 4]]),
  order("cancelled", "2026-11-20", [["a", 9], ["c", 1]]),
];
check([...unitsOnOrder(orders)], [["a", 4], ["b", 12]], "adds up what hasn't arrived, in single units; closed orders don't count");
check(orderDates(orders).get("a")?.map((d) => d.slice(0, 10)), ["2026-12-14", "2026-12-10", "2026-11-30"], "order dates, newest first, without cancelled ones");
check(orderDates(orders).has("c"), false, "an item only ever on a cancelled order was never ordered");

const on = (...dates) => dates.map((d) => `2026-${d}T16:00:00Z`);
check(usuallyEvery(on("08-27", "08-31", "09-17", "09-29", "10-13", "10-19", "10-29")), "every week or two", "pretzels: every week or two");
check(usuallyEvery(on("09-11", "10-09", "10-29")), "about every 3 weeks", "laundry detergent: about every 3 weeks");
check(usuallyEvery(on("10-06", "11-02")), "about every month", "trash bags: about every month");
check(usuallyEvery(on("08-25", "10-06")), "about every 6 weeks", "hand towels: about every 6 weeks");
check(usuallyEvery(on("10-01", "10-08", "10-15", "12-10")), "about every week", "one long break doesn't skew it");
check(usuallyEvery(on("05-01", "08-01")), "about every 3 months", "slow movers read in months");
check(usuallyEvery(on("10-06")), null, "ordered once → can't tell yet");
check(usuallyEvery(["2026-10-06T14:00:00Z", "2026-10-06T15:00:00Z"]), null, "two orders on one day count once");

console.log("\nAmazon links");
const code = "B00EXAMPL3";
check(amazonCode(`https://www.amazon.com/Some-Product-Name/dp/${code}/ref=sr_1_1?keywords=x`), code, "product page with a long name");
check(amazonCode(`https://www.amazon.com/dp/${code}?th=1`), code, "short product page");
check(amazonCode(`https://www.amazon.com/gp/product/${code}`), code, "older product page");
check(amazonCode(`https://www.amazon.com/gp/aw/d/${code.toLowerCase()}/`), code, "phone product page, any capitals");
check(amazonCode("https://www.amazon.com/s?k=Canon+PG-275"), null, "a search isn't a product");
check(amazonCode("https://a.co/d/06ih5hZe"), null, "a short link hides its product code");
check(amazonCode(`https://www.walmart.com/dp/${code}`), null, "other shops don't count");
check(amazonCode(`https://notamazon.com/dp/${code}`), null, "nor do lookalike addresses");
check(amazonCode("https://www.amazon.com/s?k=ink", ` ${code.toLowerCase()} `), code, "the product code box works too");
check(amazonCode(null, "1148327"), null, "another vendor's code isn't an Amazon code");
check(findLink("Tide PODS, 112 Count https://a.co/d/06ih5hZe"), "https://a.co/d/06ih5hZe", "finds the link in text shared from the Amazon app");
check(findLink("no link here"), null, "text without a link");
check(isAmazonShareLink("https://a.co/d/06ih5hZe") && !isAmazonShareLink(`https://www.amazon.com/dp/${code}`), true, "recognises share links");
check([isAmazonLink("https://www.amazon.com/s?k=x"), isAmazonLink("https://costco.com"), isAmazonLink(null)], [true, false, false], "recognises Amazon");
check(
  amazonCartUrl([{ code, quantity: 2 }, { code: "B00EXAMPL4", quantity: 1 }]),
  `https://www.amazon.com/gp/aws/cart/add.html?ASIN.1=${code}&Quantity.1=2&ASIN.2=B00EXAMPL4&Quantity.2=1`,
  "one link for the whole cart",
);
check(
  amazonCartUrl([{ code, quantity: 2 }, { code, quantity: 1 }, { code: "B00EXAMPL4", quantity: 0 }]),
  `https://www.amazon.com/gp/aws/cart/add.html?ASIN.1=${code}&Quantity.1=3`,
  "the same product twice is combined, and zeros are left out",
);
check(amazonCartUrl([]), null, "nothing to add → no link");

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed ? 1 : 0);
