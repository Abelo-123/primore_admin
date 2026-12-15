// Discount % is a real percent off the gross customer price, capped at
// profit so final price never goes below base cost.
export function maxCustomerDiscountPercent(profitPercent: number): number {
  const profit = Number.isFinite(profitPercent) ? Math.max(0, Math.min(1000, profitPercent)) : 0;
  return profit > 0 ? (profit / (100 + profit)) * 100 : 0;
}
export function effectiveCustomerDiscountPercent(profitPercent: number, discountPercent: number): number {
  const requested = Number.isFinite(discountPercent) ? Math.max(0, Math.min(100, discountPercent)) : 0;
  return Math.min(requested, maxCustomerDiscountPercent(profitPercent));
}
export function formatDiscountPercent(value: number): string {
  const n = Number.isFinite(value) ? value : 0;
  return `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}%`;
}
