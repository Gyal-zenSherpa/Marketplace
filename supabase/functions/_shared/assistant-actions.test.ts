import { test, expect } from 'bun:test';
import { validateCartActions } from './assistant-actions';
const products = [{ id: 'listed', in_stock: true }, { id: 'sold-out', in_stock: false }];
test('an explicit request can add a listed product and its requested quantity', () => {
  expect(validateCartActions([{ productId: 'listed', quantity: 2 }], products, true)).toEqual([{ productId: 'listed', quantity: 2 }]);
});
test('asking about related items does not change the cart', () => {
  expect(validateCartActions([{ productId: 'listed', quantity: 1 }], products, false)).toEqual([]);
});
test('unknown and unavailable items cannot be added', () => {
  expect(validateCartActions([{ productId: 'fake', quantity: 1 }, { productId: 'sold-out', quantity: 1 }], products, true)).toEqual([]);
});
test('invalid quantities and duplicate actions are rejected', () => {
  expect(validateCartActions([{ productId: 'listed', quantity: 0 }, { productId: 'listed', quantity: 1 }, { productId: 'listed', quantity: 1 }], products, true)).toEqual([{ productId: 'listed', quantity: 1 }]);
});
