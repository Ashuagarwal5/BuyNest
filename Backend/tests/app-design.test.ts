import { describe, expect, it } from 'vitest';

import { deliveryPincode, isPincode, parsePincode } from '../../App/BuyNest/src/features/delivery/delivery-pincode.js';
import { paymentDisplay } from '../../App/BuyNest/src/features/orders/payment-status.js';
import { addRecentSearch, MAX_RECENT_SEARCHES, parseRecentSearches } from '../../App/BuyNest/src/features/search/recent-searches.js';

describe('customer app: payment wording', () => {
  it('says a cash order is paid on delivery', () => {
    expect(paymentDisplay('PENDING', 'PLACED')?.label).toBe('Pay on delivery');
  });
  it('shows no payment label on an order cancelled before it was paid', () => {
    expect(paymentDisplay('PENDING', 'CANCELLED')).toBeNull();
  });
  it('does not ask for payment on delivery once the order is delivered', () => {
    expect(paymentDisplay('PENDING', 'DELIVERED')?.label).toBe('Payment not recorded yet');
  });
  it('keeps the labels for money that did move', () => {
    expect(paymentDisplay('COLLECTED', 'DELIVERED')?.label).toBe('Paid');
    expect(paymentDisplay('REFUNDED', 'CANCELLED')?.label).toBe('Refunded');
  });
});

describe('customer app: delivery pincode', () => {
  const home = { pincode: '302019', isDefault: true };
  const work = { pincode: '303604', isDefault: false };

  it('accepts only six digits that do not start with 0', () => {
    expect(isPincode(' 303604 ')).toBe(true);
    for (const text of ['', '30360', '3036045', '012345', 'abcdef']) expect(isPincode(text)).toBe(false);
  });
  it('ignores anything else found on the phone', () => {
    expect(parsePincode('303604')).toBe('303604');
    for (const value of [null, undefined, 303604, {}, '12']) expect(parsePincode(value)).toBeNull();
  });
  it('uses the typed pincode, then the default address, then nothing', () => {
    expect(deliveryPincode('110001', [work, home])).toBe('110001');
    expect(deliveryPincode(null, [work, home])).toBe('302019');
    expect(deliveryPincode(null, [work])).toBeNull();
    expect(deliveryPincode(null, [])).toBeNull();
  });
});

describe('customer app: recent searches', () => {
  it('puts the newest first and does not repeat a search', () => {
    expect(addRecentSearch(['pen', 'gift'], 'Gift')).toEqual(['Gift', 'pen']);
    expect(addRecentSearch(['pen'], '  ')).toEqual(['pen']);
  });
  it('keeps only the last few', () => {
    const many = Array.from({ length: 10 }, (_, index) => `term ${index}`).reduce<string[]>(addRecentSearch, []);
    expect(many).toHaveLength(MAX_RECENT_SEARCHES);
    expect(many[0]).toBe('term 9');
  });
  it('ignores stored data it does not understand', () => {
    expect(parseRecentSearches('pen')).toEqual([]);
    expect(parseRecentSearches(['pen', 4, '', null, 'gift'])).toEqual(['pen', 'gift']);
  });
});
