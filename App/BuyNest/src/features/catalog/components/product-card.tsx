import { Link } from 'expo-router';
import { Pressable, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Icon } from '@/components/ui/icon';
import { QuantitySelector } from '@/components/ui/quantity-selector';
import { Radius, Shadows, Spacing } from '@/constants/theme';
import { useCart } from '@/features/cart/cart-context';
import { canMeetMinimum, describeMinimum } from '@/features/cart/minimum-quantity';
import { ProductImage } from '@/features/catalog/components/product-image';
import { SaleCountdown } from '@/features/catalog/components/sale-countdown';
import { useSale } from '@/features/catalog/use-sale';
import { getStockStatus } from '@/features/catalog/stock-status';
import { NotifyCardButton } from '@/features/stock-alerts/components/notify-card-button';
import { WishlistButton } from '@/features/wishlist/components/wishlist-button';
import { useTheme } from '@/hooks/use-theme';
import type { Product } from '@/types/catalog';
import { formatCurrency, getDiscountPercent } from '@/utils/money';

type ProductCardProps = {
  product: Product;
  style?: StyleProp<ViewStyle>;
};

/**
 * A compact product tile: picture with tags (discount, new, low stock) and the wishlist heart on
 * it, then the category, name, rating, and one row with the price on the left and a round add /
 * quantity control (or a bell, when sold out) on the right. Nothing else, so cards stay short and scannable.
 */
export function ProductCard({ product, style }: ProductCardProps) {
  const theme = useTheme();
  const { getQuantity, getAvailableQuantity, getStartingQuantity, decreaseRemoves, addItem, increment, decrement } = useCart();
  const quantityInCart = getQuantity(product.id);
  const isOutOfStock = !canMeetMinimum(product);
  const minimumNote = describeMinimum(product);
  const sale = useSale(product);
  const price = sale.sellingPrice;
  const discount = getDiscountPercent(product.mrp, price);
  const stockStatus = getStockStatus(product);
  const isLowStock = !isOutOfStock && stockStatus.color === 'accent';
  // The first tap adds the minimum order quantity, so that many must still be available.
  const canAdd = getAvailableQuantity(product) >= (quantityInCart > 0 ? 1 : getStartingQuantity(product));

  return (
    <View
      style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }, style]}>
      <Link href={{ pathname: '/product/[id]', params: { id: product.id } }} asChild>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`${product.name}, ${formatCurrency(price)}${sale.remainingMs !== null ? ', sale ends soon' : ''}${product.rating ? `, rated ${product.rating.average.toFixed(1)} out of 5` : ''}${isOutOfStock ? ', out of stock' : isLowStock ? `, ${stockStatus.label.toLowerCase()}` : ''}`}
          style={({ pressed }) => pressed && styles.pressed}>
          <View>
            <ProductImage product={product} style={styles.image} />
            {isOutOfStock ? (
              <View style={[styles.dim, { backgroundColor: theme.surface }]} />
            ) : null}

            <View style={styles.tags} pointerEvents="none">
              {discount > 0 ? (
                <View style={[styles.tag, { backgroundColor: theme.accent }]}>
                  <AppText variant="captionStrong" color="textOnPrimary" style={styles.tagText}>
                    {discount}% OFF
                  </AppText>
                </View>
              ) : null}
              {product.kind === 'COMBO' ? (
                <View style={[styles.tag, { backgroundColor: theme.primary }]}>
                  <AppText variant="captionStrong" color="textOnPrimary" style={styles.tagText}>
                    COMBO
                  </AppText>
                </View>
              ) : null}
              {product.isNew ? (
                <View style={[styles.tag, { backgroundColor: theme.primary }]}>
                  <AppText variant="captionStrong" color="textOnPrimary" style={styles.tagText}>
                    NEW
                  </AppText>
                </View>
              ) : null}
            </View>

            {isLowStock ? (
              <View style={[styles.lowStock, { backgroundColor: theme.surface }]} pointerEvents="none">
                <AppText variant="captionStrong" color="accent" style={styles.tagText}>
                  {stockStatus.label}
                </AppText>
              </View>
            ) : null}

            {isOutOfStock ? (
              <View style={styles.soldOut} pointerEvents="none">
                <View style={[styles.soldOutPill, { backgroundColor: theme.text }]}>
                  <AppText variant="captionStrong" color="background">
                    Out of stock
                  </AppText>
                </View>
              </View>
            ) : null}
          </View>

          <View style={styles.body}>
            <AppText variant="overline" color="textSecondary" numberOfLines={1} style={styles.category}>
              {product.categoryName}
            </AppText>
            <AppText numberOfLines={2} style={styles.name}>
              {product.name}
            </AppText>
            {product.rating ? (
              <View style={styles.rating}>
                <AppText variant="captionStrong" color="accent">★</AppText>
                <AppText variant="captionStrong">{product.rating.average.toFixed(1)}</AppText>
                <AppText variant="caption" color="textSecondary">({product.rating.count})</AppText>
              </View>
            ) : null}
            {product.policy?.deliveryMode === 'FREE' && !isOutOfStock ? (
              <AppText variant="captionStrong" color="success" numberOfLines={1}>
                Free delivery
              </AppText>
            ) : null}
            {minimumNote && !isOutOfStock ? (
              <AppText variant="caption" color="textSecondary" numberOfLines={1}>
                {minimumNote}
              </AppText>
            ) : null}
          </View>
        </Pressable>
      </Link>

      {/* The heart and the cart controls sit outside the link, so tapping them never opens the product. */}
      <WishlistButton productId={product.id} productName={product.name} style={styles.heart} />

      <View style={styles.footer}>
        <View style={styles.priceBlock}>
          <AppText
            color={sale.remainingMs !== null ? 'danger' : undefined}
            numberOfLines={1}
            style={styles.price}>
            {formatCurrency(price)}
          </AppText>
          {discount > 0 ? (
            <AppText
              variant="caption"
              color="textSecondary"
              accessibilityLabel={`MRP ${formatCurrency(product.mrp)}`}
              style={styles.mrp}>
              {formatCurrency(product.mrp)}
            </AppText>
          ) : null}
        </View>

        {isOutOfStock ? (
          <NotifyCardButton productId={product.id} productName={product.name} />
        ) : quantityInCart > 0 ? (
          <QuantitySelector
            size="compact"
            quantity={quantityInCart}
            onIncrement={() => increment(product)}
            onDecrement={() => decrement(product)}
            canIncrement={canAdd}
            decrementRemoves={decreaseRemoves(product)}
          />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Add ${product.name} to cart`}
            onPress={() => addItem(product)}
            disabled={!canAdd}
            hitSlop={Spacing.one}
            style={({ pressed }) => [
              styles.addButton,
              { backgroundColor: theme.primary },
              Shadows.button,
              pressed && styles.pressed,
              !canAdd && styles.disabled,
            ]}>
            <Icon name="add" size={22} color="textOnPrimary" />
          </Pressable>
        )}
      </View>
      {sale.remainingMs !== null ? (
        <View style={styles.sale}>
          <SaleCountdown remainingMs={sale.remainingMs} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Radius.xlarge - 4,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    ...Shadows.card,
  },
  pressed: {
    opacity: 0.9,
    transform: [{ scale: 0.97 }],
  },
  disabled: {
    opacity: 0.4,
  },
  image: {
    width: '100%',
    aspectRatio: 1.12,
  },
  // Fades a sold-out picture so the card reads as unavailable at a glance.
  dim: {
    ...StyleSheet.absoluteFill,
    opacity: 0.55,
  },
  tags: {
    position: 'absolute',
    top: Spacing.two,
    left: Spacing.two,
    gap: Spacing.one,
    alignItems: 'flex-start',
  },
  tag: {
    paddingHorizontal: Spacing.two,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  tagText: {
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0.3,
  },
  lowStock: {
    position: 'absolute',
    left: Spacing.two,
    bottom: Spacing.two,
    paddingHorizontal: Spacing.two,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  // Over the top-right corner of the picture, above the link.
  heart: {
    position: 'absolute',
    top: Spacing.two,
    right: Spacing.two,
    zIndex: 1,
  },
  soldOut: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  soldOutPill: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: Radius.pill,
  },
  body: {
    paddingHorizontal: Spacing.three - 4,
    paddingTop: Spacing.two + 2,
    gap: 2,
  },
  category: {
    fontSize: 10,
    lineHeight: 13,
  },
  name: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
    // Two lines reserved so a one-line name does not make its card shorter than its neighbour.
    minHeight: 38,
  },
  rating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three - 4,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three - 4,
    minHeight: 60,
  },
  priceBlock: {
    flexShrink: 1,
  },
  price: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  mrp: {
    fontSize: 12,
    lineHeight: 15,
    textDecorationLine: 'line-through',
  },
  sale: {
    paddingHorizontal: Spacing.three - 4,
    paddingBottom: Spacing.two,
  },
  addButton: {
    width: 40,
    height: 40,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
