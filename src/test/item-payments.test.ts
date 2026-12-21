import { describe, expect, it } from 'vitest';
import type { OrderItem, PaymentSplit } from '@/types';
import {
  computeSelectedItemsPayment,
  formatPaidItemsLabel,
  getOrderPaidTotal,
  getPaidItemsMap,
} from '@/lib/item-payments';
import { buildBillReceipt, receiptColumnsForWidth } from '@/lib/escpos';
import { receiptHtml, receiptPlainText } from '@/lib/receipt-renderer';

const makeItem = (overrides: Partial<OrderItem> & Pick<OrderItem, 'id' | 'name' | 'price' | 'quantity'>): OrderItem => ({
  productId: `prod-${overrides.id}`,
  subtotal: overrides.subtotal ?? overrides.price * (overrides.weight ?? overrides.quantity),
  ...overrides,
});

describe('item-payments', () => {
  it('marks full payment of multiple distinct items and zeroes their remaining balances', () => {
    const items: OrderItem[] = [
      makeItem({ id: 'i1', name: 'Hamburguer', price: 25, quantity: 1 }),
      makeItem({ id: 'i2', name: 'Refri', price: 8, quantity: 1 }),
      makeItem({ id: 'i3', name: 'Batata', price: 15, quantity: 1 }),
    ];

    const calc = computeSelectedItemsPayment(items, [], { i1: 1, i2: 1 }, {
      orderType: 'balcao',
      includeServiceFee: false,
    });

    expect(calc.itemsSubtotal).toBe(33);
    expect(calc.serviceFeeTotal).toBe(0);
    expect(calc.payableTotal).toBe(33);
    expect(calc.summaryText).toBe('Itens: 1x Hamburguer, 1x Refri');

    const splits: PaymentSplit[] = [
      { id: 's1', method: 'pix', amount: calc.payableTotal, paidItems: calc.allocations },
    ];
    const map = getPaidItemsMap(items, splits);

    expect(map.i1.isFullyPaid).toBe(true);
    expect(map.i1.remainingQty).toBe(0);
    expect(map.i2.isFullyPaid).toBe(true);
    expect(map.i2.remainingAmount).toBe(0);
    expect(map.i3.isFullyPaid).toBe(false);
    expect(map.i3.isPartiallyPaid).toBe(false);
    expect(map.i3.remainingQty).toBe(1);
    expect(getOrderPaidTotal(splits)).toBe(33);
  });

  it('supports partial quantity payment with exact cent rounding on repeating decimals', () => {
    const items: OrderItem[] = [
      makeItem({ id: 'soda', name: 'Refrigerante', price: 10 / 3, quantity: 3, subtotal: 10 }),
    ];

    const first = computeSelectedItemsPayment(items, [], { soda: 1 }, {
      orderType: 'balcao',
      includeServiceFee: false,
    });
    expect(first.payableTotal).toBe(3.33);

    const splits: PaymentSplit[] = [
      { id: 's1', method: 'dinheiro', amount: first.payableTotal, paidItems: first.allocations },
    ];
    const afterFirst = getPaidItemsMap(items, splits);
    expect(afterFirst.soda.isPartiallyPaid).toBe(true);
    expect(afterFirst.soda.isFullyPaid).toBe(false);
    expect(afterFirst.soda.paidQty).toBe(1);
    expect(afterFirst.soda.remainingQty).toBe(2);
    expect(afterFirst.soda.remainingAmount).toBe(6.67);

    const second = computeSelectedItemsPayment(items, splits, { soda: 2 }, {
      orderType: 'balcao',
      includeServiceFee: false,
    });
    expect(second.payableTotal).toBe(6.67);

    const afterSecond = getPaidItemsMap(items, [
      ...splits,
      { id: 's2', method: 'pix', amount: second.payableTotal, paidItems: second.allocations },
    ]);
    expect(afterSecond.soda.isFullyPaid).toBe(true);
    expect(afterSecond.soda.remainingQty).toBe(0);
    expect(afterSecond.soda.remainingAmount).toBe(0);
  });

  it('treats weight-based items as a single selectable unit', () => {
    const items: OrderItem[] = [
      makeItem({ id: 'w1', name: 'Picanha (kg)', price: 60, quantity: 1, weight: 0.45, subtotal: 27 }),
    ];

    const mapBefore = getPaidItemsMap(items, []);
    expect(mapBefore.w1.totalQty).toBe(1);
    expect(mapBefore.w1.remainingQty).toBe(1);

    const calc = computeSelectedItemsPayment(items, [], { w1: 3 }, {
      orderType: 'mesa',
      includeServiceFee: false,
    });
    expect(calc.allocations).toEqual([
      { itemId: 'w1', quantity: 1, amount: 27, name: 'Picanha (kg)' },
    ]);
    expect(calc.payableTotal).toBe(27);
  });

  it('applies proportional 10% service fee on mesa only for non-exempt items when enabled', () => {
    const items: OrderItem[] = [
      makeItem({ id: 'food', name: 'Prato Feito', productId: 'p-food', price: 40, quantity: 1 }),
      makeItem({ id: 'exempt', name: 'Cigarro', productId: 'p-exempt', price: 10, quantity: 1 }),
    ];
    const products = [
      { id: 'p-food', serviceFeeExempt: false },
      { id: 'p-exempt', serviceFeeExempt: true },
    ];

    const withFee = computeSelectedItemsPayment(items, [], { food: 1, exempt: 1 }, {
      orderType: 'mesa',
      products,
      serviceFeePercentage: 10,
      includeServiceFee: true,
    });
    expect(withFee.itemsSubtotal).toBe(50);
    expect(withFee.serviceFeeTotal).toBe(4);
    expect(withFee.payableTotal).toBe(54);
    expect(withFee.allocations[0].serviceFee).toBe(4);
    expect(withFee.allocations[1].serviceFee).toBeUndefined();

    const withoutFee = computeSelectedItemsPayment(items, [], { food: 1, exempt: 1 }, {
      orderType: 'mesa',
      products,
      serviceFeePercentage: 10,
      includeServiceFee: false,
    });
    expect(withoutFee.serviceFeeTotal).toBe(0);
    expect(withoutFee.payableTotal).toBe(50);

    const onBalcao = computeSelectedItemsPayment(items, [], { food: 1 }, {
      orderType: 'balcao',
      products,
      serviceFeePercentage: 10,
      includeServiceFee: true,
    });
    expect(onBalcao.serviceFeeTotal).toBe(0);
    expect(onBalcao.payableTotal).toBe(40);
  });

  it('restores items automatically when a split is removed (estorno)', () => {
    const items: OrderItem[] = [
      makeItem({ id: 'i1', name: 'X-Salada', price: 22, quantity: 1 }),
    ];
    const splits: PaymentSplit[] = [
      { id: 's1', method: 'pix', amount: 22, paidItems: [{ itemId: 'i1', quantity: 1, amount: 22, name: 'X-Salada' }] },
    ];
    expect(getPaidItemsMap(items, splits).i1.isFullyPaid).toBe(true);
    expect(getPaidItemsMap(items, []).i1.isFullyPaid).toBe(false);
    expect(formatPaidItemsLabel(splits[0].paidItems)).toBe('1x X-Salada');
  });

  it('clamps payable total to remaining balance when discounts or free-amount splits exist', () => {
    const items: OrderItem[] = [
      makeItem({ id: 'i1', name: 'Pizza', price: 60, quantity: 1 }),
    ];
    const calc = computeSelectedItemsPayment(items, [], { i1: 1 }, {
      orderType: 'balcao',
      includeServiceFee: false,
      maxRemaining: 45,
    });
    expect(calc.rawTotal).toBe(60);
    expect(calc.payableTotal).toBe(45);
    expect(calc.cappedByRemaining).toBe(true);
  });

  it('renders [PAGO], partial markers, strikethrough HTML and remaining balance on bill receipts', () => {
    const bill = {
      id: 'order-partial-1',
      orderType: 'mesa',
      tableNumber: 4,
      createdAt: '2026-12-20T22:00:00.000Z',
      customerName: 'Mesa 4',
      items: [
        { id: 'h1', name: 'Hamburguer Artesanal', quantity: 1, price: 25, subtotal: 25 },
        { id: 'r1', name: 'Refrigerante Lata', quantity: 3, price: 8, subtotal: 24 },
        { id: 'b1', name: 'Batata Frita', quantity: 1, price: 15, subtotal: 15 },
      ],
      total: 64,
      serviceFee: 0,
      paymentSplits: [
        {
          method: 'pix',
          amount: 33,
          paidItems: [
            { itemId: 'h1', quantity: 1, amount: 25, name: 'Hamburguer Artesanal' },
            { itemId: 'r1', quantity: 1, amount: 8, name: 'Refrigerante Lata' },
          ],
        },
      ],
    };

    for (const width of [58, 80]) {
      const cols = receiptColumnsForWidth(width);
      const bytes = buildBillReceipt(bill, width, { storeName: 'Loja Teste' }, 'utf8');
      const plain = receiptPlainText(bytes, cols);
      const html = receiptHtml(bytes, cols);

      expect(plain).toContain('[PAGO]');
      expect(plain).toContain('[1/3 PAGO]');
      expect(plain).toContain('(-) JA PAGO:');
      expect(plain).toContain('(=) FALTA PAGAR:');
      for (const line of plain.split('\n')) {
        expect(line.length).toBeLessThanOrEqual(cols);
      }
      expect(html).toContain('receipt-strikethrough');
      // Only exact [PAGO] lines get strikethrough, not [1/3 PAGO]
      expect(html).not.toMatch(/receipt-strikethrough[^>]*>[^<]*\[1\/3 PAGO\]/);
      // Unpaid item line stays unmarked
      expect(plain).toContain('1x Batata Frita');
      expect(plain).not.toContain('[PAGO] 1x Batata Frita');
    }
  });

  it('omits remaining balance summary on fully paid bills', () => {
    const bill = {
      id: 'order-full-1',
      orderType: 'balcao',
      createdAt: '2026-12-20T22:00:00.000Z',
      customerName: 'Cliente',
      items: [{ id: 'h1', name: 'Hamburguer', quantity: 1, price: 25, subtotal: 25 }],
      total: 25,
      paymentSplits: [
        {
          method: 'pix',
          amount: 25,
          paidItems: [{ itemId: 'h1', quantity: 1, amount: 25, name: 'Hamburguer' }],
        },
      ],
    };
    const cols = receiptColumnsForWidth(80);
    const plain = receiptPlainText(buildBillReceipt(bill, 80, {}, 'utf8'), cols);
    expect(plain).toContain('[PAGO] 1x Hamburguer');
    expect(plain).not.toContain('(-) JA PAGO:');
    expect(plain).not.toContain('(=) FALTA PAGAR:');
  });
});
