import type { ReactNode } from "react";
import { ArrowRightLeft, ClipboardCheck, Flag, Minus, Package, Plus } from "lucide-react";
import {
  buttonClasses,
  Card,
  LocationPath,
  PageHeader,
  PhaseTag,
  StockStatusBadge,
} from "../components/ui";
import { cn } from "../lib/cn";
import { getStockStatus } from "../lib/stock";

const PALETTE = [
  { name: "Bermuda Pink", hex: "#F283A5", use: "Signature accent: logo, active navigation", swatch: "bg-bermuda-pink" },
  { name: "Pink Blush", hex: "#FCE8EF", use: "Soft highlights, selected items", swatch: "bg-blush" },
  { name: "Bermuda Teal", hex: "#63B9B1", use: "Secondary accent", swatch: "bg-bermuda-teal" },
  { name: "Deep Lagoon", hex: "#1E5E59", use: "Buttons, links, key actions", swatch: "bg-lagoon" },
  { name: "Pink Sand", hex: "#FBF7F3", use: "Page background", swatch: "bg-sand" },
  { name: "Ink", hex: "#1F2A30", use: "Body text", swatch: "bg-ink" },
];

// Sample data only, to show how inventory will look. Not real stock.
const SAMPLE_ROWS = [
  { name: "Bath towels", category: "Towels & Linens", path: ["Locker rooms", "Towel shelf"], qty: 42, unit: "each", par: 60 },
  { name: "Shampoo, 1 gal", category: "Bathroom Supplies", path: ["Closet 1", "Back shelf"], qty: 3, unit: "bottles", par: 4 },
  { name: "Toilet paper", category: "Paper Products", path: ["Closet 2"], qty: 96, unit: "rolls", par: 48 },
  { name: "Golf balls", category: "Golf & Simulator", path: ["Sim 2", "Ball storage"], qty: 0, unit: "dozen", par: 2 },
  { name: "Disinfectant wipes", category: "Cleaning Supplies", path: ["Laundry room"], qty: 12, unit: "canisters", par: 6 },
];

function Section(props: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="mt-12 first:mt-0">
      <h2 className="font-display text-2xl font-semibold text-ink sm:text-3xl">{props.title}</h2>
      {props.description && <p className="mt-1 max-w-2xl text-sm text-ink-muted">{props.description}</p>}
      <div className="mt-5">{props.children}</div>
    </section>
  );
}

export function StyleGuidePage() {
  return (
    <div>
      <PageHeader
        eyebrow="Design system"
        title="Style guide"
        description="The colors, type and building blocks every screen is made from. Everything below uses sample data."
      />

      <Section title="Colors" description="Drawn from the Bermuda Club logo. Pink and teal are accents; text uses Ink and Deep Lagoon for readability.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {PALETTE.map((c) => (
            <div key={c.name} className="overflow-hidden rounded-2xl border border-line bg-white">
              <div className={cn("h-20 border-b border-line", c.swatch)} />
              <div className="p-3">
                <p className="font-medium text-ink">{c.name}</p>
                <p className="tabular text-xs text-ink-muted">{c.hex}</p>
                <p className="mt-1 text-xs leading-snug text-ink-muted">{c.use}</p>
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Typography" description="Cormorant Garamond for headings, Inter for everything you read and tap.">
        <Card>
          <p className="eyebrow">Eyebrow label</p>
          <p className="mt-2 font-display text-5xl font-semibold leading-tight text-ink">Welcome to the Club</p>
          <p className="mt-2 font-display text-3xl font-semibold text-ink">Section heading</p>
          <p className="mt-3 max-w-xl leading-relaxed text-ink">
            Body text is set in Inter for clarity on any screen. Quantities use aligned figures:{" "}
            <span className="tabular font-semibold">1,248 · 96 · 7</span>.
          </p>
          <p className="mt-1 text-sm text-ink-muted">Secondary text for hints and details.</p>
        </Card>
      </Section>

      <Section title="Stock status" description="Always color + icon + word, so status is clear at a glance and for color-blind staff.">
        <div className="flex flex-wrap items-center gap-3">
          <StockStatusBadge status="ok" />
          <StockStatusBadge status="low" />
          <StockStatusBadge status="out" />
          <PhaseTag phase={2} />
        </div>
      </Section>

      <Section title="Buttons" description="Large buttons (56 px) are used for staff actions on phones.">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={buttonClasses("primary")}>Primary</button>
          <button type="button" className={buttonClasses("secondary")}>Secondary</button>
          <button type="button" className={buttonClasses("quiet")}>Quiet</button>
          <button type="button" className={buttonClasses("danger")}>Delete</button>
          <button type="button" className={buttonClasses("primary", "lg")}>Large action</button>
        </div>
      </Section>

      <Section title="Inventory table" description="How lists of items will look in the management dashboard.">
        <div className="overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead>
              <tr className="border-b border-line bg-sand/60 text-xs uppercase tracking-wider text-ink-muted">
                <th scope="col" className="px-4 py-3 font-semibold">Item</th>
                <th scope="col" className="px-4 py-3 font-semibold">Location</th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">On hand</th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">Par</th>
                <th scope="col" className="px-4 py-3 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {SAMPLE_ROWS.map((row) => (
                <tr key={row.name} className="hover:bg-sand/50">
                  <td className="px-4 py-3">
                    <p className="font-medium text-ink">{row.name}</p>
                    <p className="text-xs text-ink-muted">{row.category}</p>
                  </td>
                  <td className="px-4 py-3">
                    <LocationPath path={row.path} />
                  </td>
                  <td className="tabular whitespace-nowrap px-4 py-3 text-right">
                    <span className="font-semibold text-ink">{row.qty}</span>{" "}
                    <span className="text-ink-muted">{row.unit}</span>
                  </td>
                  <td className="tabular px-4 py-3 text-right text-ink-muted">{row.par}</td>
                  <td className="px-4 py-3">
                    <StockStatusBadge status={getStockStatus(row.qty, row.par)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Item card" description="What staff will see after searching for an item (Phase 2 actions shown).">
        <Card className="max-w-xl">
          <div className="flex gap-4">
            <div className="flex size-20 shrink-0 items-center justify-center rounded-xl bg-sand-deep text-ink-muted">
              <Package aria-hidden className="size-8" strokeWidth={1.5} />
            </div>
            <div className="min-w-0">
              <p className="eyebrow">Towels & Linens</p>
              <p className="mt-1 font-display text-3xl font-semibold leading-tight text-ink">Bath towels</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="tabular text-lg font-semibold text-ink">42</span>
                <span className="text-sm text-ink-muted">each, total · par 60</span>
                <StockStatusBadge status="low" />
              </div>
            </div>
          </div>

          <ul className="mt-5 divide-y divide-line rounded-xl border border-line">
            <li className="flex items-center justify-between gap-3 px-4 py-3">
              <LocationPath path={["Locker rooms", "Towel shelf"]} />
              <span className="tabular font-semibold text-ink">30</span>
            </li>
            <li className="flex items-center justify-between gap-3 px-4 py-3">
              <LocationPath path={["Wellness area", "Sauna rack"]} />
              <span className="tabular font-semibold text-ink">12</span>
            </li>
          </ul>

          <div className="mt-5 grid grid-cols-2 gap-3">
            <button type="button" className={buttonClasses("primary", "lg")}>
              <Minus aria-hidden className="size-5" /> Take
            </button>
            <button type="button" className={buttonClasses("primary", "lg")}>
              <Plus aria-hidden className="size-5" /> Add
            </button>
            <button type="button" className={buttonClasses("secondary", "lg")}>
              <ClipboardCheck aria-hidden className="size-5" /> Count
            </button>
            <button type="button" className={buttonClasses("secondary", "lg")}>
              <ArrowRightLeft aria-hidden className="size-5" /> Move
            </button>
            <button type="button" className={buttonClasses("quiet", "lg", "col-span-2")}>
              <Flag aria-hidden className="size-5" /> Report a problem
            </button>
          </div>
        </Card>
      </Section>
    </div>
  );
}
