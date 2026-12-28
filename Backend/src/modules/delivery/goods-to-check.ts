import { prisma } from '../../lib/prisma.js';
import { physicalLines } from '../catalog/product-offers.js';

/** An order's lines with what a combo contains, for physicalLines. */
export const linesSelect = { productId: true, quantity: true, components: { select: { productId: true, unitsPerPack: true } } } as const;

/** The items to check, as the shelf counts them. */
export async function goodsToCheck(orderId: string) {
  const lines = physicalLines(await prisma.orderItem.findMany({ where: { orderId }, select: linesSelect }));
  const products = await prisma.product.findMany({
    where: { id: { in: lines.map((line) => line.productId) } },
    select: { id: true, name: true, sku: true, stockQuantity: true, reservedQuantity: true },
  });
  const byId = new Map(products.map((product) => [product.id, product]));
  return lines.map((line) => {
    const product = byId.get(line.productId);
    return {
      productId: line.productId, name: product?.name ?? '', sku: product?.sku ?? '', quantity: line.quantity,
      // How many others are free to replace damaged ones if the order is kept.
      spareQuantity: product ? Math.max(0, product.stockQuantity - product.reservedQuantity) : 0,
    };
  });
}
