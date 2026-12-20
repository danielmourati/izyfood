import { describe, expect, it } from 'vitest';
import {
  PIAUAI_VOUCHER_LOSS_DISCLAIMER,
  isVouchersEnabled,
  isVouchersEnabledForContext,
  usesMinimalPiauaiVoucherLayout,
} from '@/lib/voucher-feature';
import {
  buildReplacementVoucher,
  computeVoucherExchangeDiff,
  expandCartToVouchers,
  getVoucherDateRange,
  groupFinalizedBatchesByMonth,
  isVoucherInDateRange,
  sortCategoriesForVouchers,
  voucherToReceiptData,
} from '@/lib/vouchers';
import {
  buildOrderReceipt,
  buildVoucherBatchReceipt,
  buildVoucherReceipt,
  receiptColumnsForWidth,
} from '@/lib/escpos';
import { receiptHtml, receiptLines, receiptPlainText } from '@/lib/receipt-renderer';
import type { Product } from '@/types';

function countBytePair(bytes: Uint8Array, b0: number, b1: number): number {
  let count = 0;
  for (let i = 0; i < bytes.length - 1; i += 1) {
    if (bytes[i] === b0 && bytes[i + 1] === b1) count += 1;
  }
  return count;
}

const makeProduct = (id: string, name: string, price: number): Product => ({
  id,
  name,
  price,
  categoryId: 'cat-1',
  type: 'unit',
  unit: 'un',
  stock: 100,
  loyaltyEligible: false,
  controlStock: true,
});

describe('Vouchers feature flag (tenant piauai only)', () => {
  it('enables vouchers only for piauai tenant', () => {
    expect(isVouchersEnabled('piauai')).toBe(true);
    expect(isVouchersEnabled('  PIAUAI ')).toBe(true);
    expect(isVouchersEnabled('loja-padrao')).toBe(false);
    expect(isVouchersEnabled('zezinho')).toBe(false);
    expect(isVouchersEnabled(null)).toBe(false);
    expect(isVouchersEnabled(undefined)).toBe(false);
  });

  it('enables vouchers via either route slug or user tenantSlug context', () => {
    expect(isVouchersEnabledForContext('piauai', 'default')).toBe(true);
    expect(isVouchersEnabledForContext(undefined, 'piauai')).toBe(true);
    expect(isVouchersEnabledForContext('piauai', 'piauai')).toBe(true);
    expect(isVouchersEnabledForContext('loja-padrao', 'loja-padrao')).toBe(false);
    expect(isVouchersEnabledForContext(undefined, undefined)).toBe(false);
  });
});

describe('Consumption voucher batch expansion & category ordering', () => {
  it('expands 10 cervejas + 5 drinks into 15 numbered individual vouchers with unique codes', () => {
    const beer = makeProduct('p-beer', 'Cerveja Heineken Long Neck', 12);
    const drink = makeProduct('p-drink', 'Caipirinha de Limão', 18);

    const vouchers = expandCartToVouchers({
      tenantId: 'tenant-piauai',
      orderId: 'order-123',
      saleId: 'sale-456',
      batchCode: '8K2P',
      issuedBy: 'u-1',
      issuedByName: 'Adriano',
      issuedAt: '2026-12-12T20:00:00Z',
      items: [
        { product: beer, quantity: 10 },
        { product: drink, quantity: 5 },
      ],
    });

    expect(vouchers).toHaveLength(15);
    const codes = new Set(vouchers.map(v => v.code));
    expect(codes.size).toBe(15);
    expect(vouchers[0].code).toBe('F-8K2P-01');
    expect(vouchers[0].sequenceNumber).toBe(1);
    expect(vouchers[0].batchItemTotal).toBe(10);
    expect(vouchers[9].sequenceNumber).toBe(10);
    expect(vouchers[9].batchItemTotal).toBe(10);
    expect(vouchers[10].productName).toBe('Caipirinha de Limão');
    expect(vouchers[10].sequenceNumber).toBe(1);
    expect(vouchers[10].batchItemTotal).toBe(5);
    expect(vouchers[14].code).toBe('F-8K2P-15');
    expect(vouchers[14].sequenceNumber).toBe(5);
    expect(vouchers[14].batchItemTotal).toBe(5);
    expect(vouchers.every(v => v.status === 'emitida' && v.reprintCount === 0)).toBe(true);
  });

  it('prioritizes bar categories such as Cervejas and Drinks ahead of non-bar categories', () => {
    const ordered = sortCategoriesForVouchers([
      { id: '1', name: 'Cuscuz (Milho/Arroz)' },
      { id: '2', name: 'Drinks' },
      { id: '3', name: 'Tapioca' },
      { id: '4', name: 'Cervejas' },
    ]);
    expect(ordered[0].name).toBe('Cervejas');
    expect(ordered[1].name).toBe('Drinks');
  });
});

describe('ESC/POS voucher batch encoding, per-voucher paper cuts & HTML preview', () => {
  it('emits one ESC @, one FS . and one GS V cut command for every single voucher in the batch', () => {
    const beer = makeProduct('p-beer', 'Cerveja Brahma Duplo Malte', 10);
    const drink = makeProduct('p-drink', 'Drink Gin Tônica', 22);
    const vouchers = expandCartToVouchers({
      tenantId: 'tenant-piauai',
      orderId: 'order-abc',
      batchCode: 'AB34',
      items: [
        { product: beer, quantity: 10 },
        { product: drink, quantity: 5 },
      ],
    });

    const bytes = buildVoucherBatchReceipt(
      vouchers.map(v => voucherToReceiptData(v)),
      80,
      { storeName: 'PiaUai', feedLines: 4 },
      'cp850',
    );

    expect(countBytePair(bytes, 0x1d, 0x56)).toBe(15); // 15 GS V cut commands
    expect(countBytePair(bytes, 0x1b, 0x40)).toBe(15); // 15 ESC @ init commands
    expect(countBytePair(bytes, 0x1c, 0x2e)).toBe(15); // 15 FS . Chinese-mode cancel commands
  });

  it('respects 58mm and 80mm line column capacities and renders reprint banner when requested', () => {
    const voucherData = {
      code: 'F-9Z4M-01',
      productName: 'Caipiroska Especial de Morango com Kiwi',
      unitPrice: 24,
      sequenceNumber: 1,
      batchItemTotal: 5,
      issuedAt: '2026-12-12T20:10:00Z',
      issuedByName: 'Adriano',
      isReprint: true,
    };

    for (const width of [58, 80]) {
      const cols = receiptColumnsForWidth(width);
      const raw = buildVoucherReceipt(voucherData, width, { storeName: 'PiaUai' }, 'utf8');
      const txt = receiptPlainText(raw, cols);
      expect(txt).toContain('FICHA DE CONSUMAÇÃO');
      expect(txt).toContain('*** REIMPRESSÃO ***');
      expect(txt).toContain('F-9Z4M-01');
      expect(txt).toContain('01/05');
      for (const line of txt.split('\n')) {
        expect(line.length).toBeLessThanOrEqual(cols);
      }
    }
  });

  it('splits multi-voucher HTML preview on GS V cut boundaries while keeping single order HTML intact', () => {
    const beer = makeProduct('p-beer', 'Heineken 600ml', 14);
    const vouchers = expandCartToVouchers({
      tenantId: 'tenant-piauai',
      orderId: 'order-preview',
      batchCode: 'XY78',
      items: [{ product: beer, quantity: 3 }],
    });
    const batchBytes = buildVoucherBatchReceipt(
      vouchers.map(v => voucherToReceiptData(v)),
      80,
      { storeName: 'PiaUai' },
      'utf8',
    );
    const multiHtml = receiptHtml(batchBytes, receiptColumnsForWidth(80));
    expect(multiHtml.match(/class="thermal-receipt receipt-cut-ticket"/g)).toHaveLength(3);
    expect(multiHtml.match(/class="receipt-cut-divider"/g)).toHaveLength(2);

    const singleOrderBytes = buildOrderReceipt(
      {
        id: 'o1',
        orderType: 'balcao',
        createdAt: '2026-12-12T20:00:00Z',
        total: 14,
        items: [{ name: 'Heineken 600ml', quantity: 1, price: 14, subtotal: 14 }],
      },
      80,
      {},
      'utf8',
    );
    const singleHtml = receiptHtml(singleOrderBytes, receiptColumnsForWidth(80));
    expect(singleHtml).not.toContain('receipt-cut-divider');
  });

  it('uses minimal double-font product layout with store name, datetime, and loss disclaimer for piauai only', () => {
    expect(usesMinimalPiauaiVoucherLayout('piauai')).toBe(true);
    expect(usesMinimalPiauaiVoucherLayout('PIAUAI')).toBe(true);
    expect(usesMinimalPiauaiVoucherLayout('loja-padrao')).toBe(false);

    const beer = makeProduct('p-beer', 'Cerveja Heineken 600ml', 14);
    const vouchers = expandCartToVouchers({
      tenantId: 'tenant-piauai',
      orderId: 'order-min',
      batchCode: 'MN01',
      issuedByName: 'Adriano',
      issuedAt: '2026-12-13T09:14:00Z',
      items: [{ product: beer, quantity: 2 }],
    });

    const receiptData = voucherToReceiptData(vouchers[0], {
      tenantSlug: 'piauai',
      storeName: 'PiaUai',
    });
    expect(receiptData.minimalLayout).toBe(true);

    for (const width of [58, 80]) {
      const cols = receiptColumnsForWidth(width);
      const cp850Bytes = buildVoucherReceipt(receiptData, width, { storeName: 'PiaUai' }, 'cp850');
      expect(countBytePair(cp850Bytes, 0x1d, 0x56)).toBe(1);
      expect(countBytePair(cp850Bytes, 0x1c, 0x2e)).toBe(1);

      const bytes = buildVoucherReceipt(receiptData, width, { storeName: 'PiaUai' }, 'utf8');
      expect(countBytePair(bytes, 0x1d, 0x56)).toBe(1);

      const plain = receiptPlainText(bytes, cols);
      expect(plain).toContain('PIAUAI');
      expect(plain).toContain('CERVEJA HEINEKEN');
      expect(plain).toContain('perda');
      expect(plain).not.toContain('Atendente:');
      expect(plain).not.toContain('Valor:');
      expect(plain).not.toContain('Código:');

      const lines = receiptLines(bytes);
      const productLines = lines.filter(l => l.text.includes('CERVEJA') || l.text.includes('HEINEKEN'));
      const headerLine = lines.find(l => l.text.includes('PIAUAI'));
      const footerLine = lines.find(l => l.text.includes('responsabiliza'));
      expect(productLines.length).toBeGreaterThan(0);
      expect(productLines.every(l => l.double)).toBe(true);
      expect(headerLine?.double).toBe(false);
      expect(footerLine?.double).toBe(false);
      expect(PIAUAI_VOUCHER_LOSS_DISCLAIMER).toContain('não se responsabiliza');
    }
  });
});

describe('Voucher item exchange helpers', () => {
  it('computes exchange price differences accurately (same, upgrade, downgrade, cents)', () => {
    expect(computeVoucherExchangeDiff(16, 16)).toBe(0);
    expect(computeVoucherExchangeDiff(16, 20)).toBe(4);
    expect(computeVoucherExchangeDiff(22, 16)).toBe(-6);
    expect(computeVoucherExchangeDiff(19.9, 24.55)).toBe(4.65);
  });

  it('builds a fresh replacement voucher preserving batch/order/sale links and printing as non-reprint', () => {
    const original = expandCartToVouchers({
      tenantId: 'tenant-piauai',
      batchId: 'batch-1',
      orderId: 'order-1',
      saleId: 'sale-1',
      batchCode: 'MAUK',
      issuedBy: 'u-1',
      issuedByName: 'Adriano',
      issuedAt: '2026-12-20T19:07:27Z',
      items: [{ product: makeProduct('p-old', 'Caipifruta', 16), quantity: 1 }],
    })[0];

    const replacement = buildReplacementVoucher({
      originalVoucher: original,
      newProduct: makeProduct('p-new', 'Caipirinha Limão', 18),
      issuedBy: 'u-2',
      issuedByName: 'Carlos',
      issuedAt: '2026-12-20T19:20:00Z',
      replacementCode: 'F-TRK9-01',
    });

    expect(replacement.id).not.toBe(original.id);
    expect(replacement.code).toBe('F-TRK9-01');
    expect(replacement.tenantId).toBe('tenant-piauai');
    expect(replacement.batchId).toBe('batch-1');
    expect(replacement.orderId).toBe('order-1');
    expect(replacement.saleId).toBe('sale-1');
    expect(replacement.productId).toBe('p-new');
    expect(replacement.productName).toBe('Caipirinha Limão');
    expect(replacement.unitPrice).toBe(18);
    expect(replacement.status).toBe('emitida');
    expect(replacement.sequenceNumber).toBe(1);
    expect(replacement.batchItemTotal).toBe(1);
    expect(replacement.reprintCount).toBe(0);
    expect(replacement.issuedByName).toBe('Carlos');

    const receipt = voucherToReceiptData(replacement, {
      isReprint: false,
      tenantSlug: 'piauai',
      storeName: 'PiaUai',
    });
    expect(receipt.isReprint).toBe(false);
    expect(receipt.minimalLayout).toBe(true);
    expect(receipt.productName).toBe('Caipirinha Limão');
  });
});

describe('Voucher date filters & month grouping', () => {
  // Sunday, Dec 20, 2026 15:00 BRT
  const ref = new Date('2026-12-20T15:00:00-03:00');

  it('computes accurate Sao Paulo date ranges for presets and custom periods', () => {
    expect(getVoucherDateRange('all', { referenceDate: ref })).toEqual({});

    expect(getVoucherDateRange('today', { referenceDate: ref })).toEqual({
      from: new Date('2026-12-20T00:00:00-03:00').toISOString(),
      to: new Date('2026-12-20T23:59:59.999-03:00').toISOString(),
    });

    expect(getVoucherDateRange('yesterday', { referenceDate: ref })).toEqual({
      from: new Date('2026-12-19T00:00:00-03:00').toISOString(),
      to: new Date('2026-12-19T23:59:59.999-03:00').toISOString(),
    });

    expect(getVoucherDateRange('this_week', { referenceDate: ref })).toEqual({
      from: new Date('2026-12-14T00:00:00-03:00').toISOString(),
      to: new Date('2026-12-20T23:59:59.999-03:00').toISOString(),
    });

    expect(getVoucherDateRange('last_week', { referenceDate: ref })).toEqual({
      from: new Date('2026-12-07T00:00:00-03:00').toISOString(),
      to: new Date('2026-12-13T23:59:59.999-03:00').toISOString(),
    });

    expect(getVoucherDateRange('this_month', { referenceDate: ref })).toEqual({
      from: new Date('2026-12-01T00:00:00-03:00').toISOString(),
      to: new Date('2026-12-20T23:59:59.999-03:00').toISOString(),
    });

    expect(getVoucherDateRange('last_month', { referenceDate: ref })).toEqual({
      from: new Date('2026-11-01T00:00:00-03:00').toISOString(),
      to: new Date('2026-11-30T23:59:59.999-03:00').toISOString(),
    });

    expect(
      getVoucherDateRange('custom', { customFrom: '2026-12-05', customTo: '2026-12-10' }),
    ).toEqual({
      from: new Date('2026-12-05T00:00:00-03:00').toISOString(),
      to: new Date('2026-12-10T23:59:59.999-03:00').toISOString(),
    });
  });

  it('filters timestamps cleanly against range boundaries', () => {
    const range = getVoucherDateRange('today', { referenceDate: ref });
    expect(isVoucherInDateRange('2026-12-20T23:30:00-03:00', range)).toBe(true);
    expect(isVoucherInDateRange('2026-12-19T23:59:59-03:00', range)).toBe(false);
    expect(isVoucherInDateRange('invalid-date', range)).toBe(false);
    expect(isVoucherInDateRange('2026-01-01T00:00:00Z', {})).toBe(true);
  });

  it('groups finalized batches by month descending using pt-BR labels', () => {
    const grouped = groupFinalizedBatchesByMonth([
      { id: 'b1', issuedAt: '2026-11-15T18:00:00-03:00' },
      { id: 'b2', issuedAt: '2026-12-20T22:00:00-03:00' },
      { id: 'b3', issuedAt: '2026-12-01T01:00:00-03:00' },
    ]);

    expect(grouped.map(g => g.monthKey)).toEqual(['2026-12', '2026-11']);
    expect(grouped[0].monthLabel).toBe('Dezembro de 2026');
    expect(grouped[0].batches.map(b => b.id)).toEqual(['b2', 'b3']);
    expect(grouped[1].monthLabel).toBe('Novembro de 2026');
    expect(grouped[1].batches.map(b => b.id)).toEqual(['b1']);
  });
});
