export interface CartAction { productId: string; quantity: number }
export function validateCartActions(
  actions: CartAction[], available: { id: string; in_stock: boolean | null }[], requested: boolean,
): CartAction[] {
  if (!requested) return [];
  const stock = new Set(available.filter(p => p.in_stock).map(p => p.id));
  const seen = new Set<string>();
  return actions.filter(a => {
    if (!stock.has(a.productId) || seen.has(a.productId) || !Number.isInteger(a.quantity) || a.quantity < 1 || a.quantity > 100) return false;
    seen.add(a.productId);
    return true;
  });
}
