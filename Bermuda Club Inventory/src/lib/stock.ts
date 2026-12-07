export type StockStatus = "ok" | "low" | "out";

/**
 * Stock status rule used everywhere in the app:
 * - out: nothing on hand
 * - low: at or below the par (minimum) level, when a par is set
 * - ok:  otherwise (items with no par never show "low")
 */
export function getStockStatus(quantity: number, parLevel?: number | null): StockStatus {
  if (quantity <= 0) return "out";
  if (parLevel != null && quantity <= parLevel) return "low";
  return "ok";
}
