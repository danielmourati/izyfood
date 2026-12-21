export const OUT_OF_STOCK_MESSAGE = 'Produto sem estoque disponível.';

export function isProductOutOfStock(
  product: { controlStock?: boolean; stock?: number | null } | null | undefined,
): boolean {
  if (!product || !product.controlStock) return false;
  return Number(product.stock ?? 0) <= 0;
}
