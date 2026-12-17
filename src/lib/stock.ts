export type StockStatus = "ok" | "low" | "out";

/**
 * Stock status rule used everywhere in the app:
 * - out: nothing on hand
 * - low: at or below "Reorder at", when one is set
 * - ok:  otherwise (items with no Reorder at never show "low")
 */
export function getStockStatus(quantity: number, reorderAt?: number | null): StockStatus {
  if (quantity <= 0) return "out";
  if (reorderAt != null && quantity <= reorderAt) return "low";
  return "ok";
}
