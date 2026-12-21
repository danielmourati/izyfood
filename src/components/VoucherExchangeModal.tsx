import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Check, Loader2, Printer, Search, X } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { fmt } from '@/lib/utils';
import { isProductOutOfStock } from '@/lib/stock';
import {
  type ConsumptionVoucher,
  type VoucherExchangeReason,
  VOUCHER_EXCHANGE_REASONS,
  computeVoucherExchangeDiff,
  sortCategoriesForVouchers,
} from '@/lib/vouchers';
import type { Product, ProductCategory } from '@/types';

export interface VoucherExchangeConfirmPayload {
  newProduct: Product;
  reasonKey: VoucherExchangeReason;
  reasonText: string;
  paymentMethod: 'dinheiro' | 'pix' | 'cartao';
  recordFinancialAdjustment: boolean;
  printNewVoucher: boolean;
}

interface VoucherExchangeModalProps {
  open: boolean;
  voucher: ConsumptionVoucher | null;
  products: Product[];
  categories: ProductCategory[];
  submitting?: boolean;
  onClose: () => void;
  onConfirm: (payload: VoucherExchangeConfirmPayload) => void;
}

const PAYMENT_OPTIONS: { value: 'dinheiro' | 'pix' | 'cartao'; label: string }[] = [
  { value: 'dinheiro', label: 'Dinheiro' },
  { value: 'pix', label: 'Pix' },
  { value: 'cartao', label: 'Cartão' },
];

export function VoucherExchangeModal({
  open,
  voucher,
  products,
  categories,
  submitting = false,
  onClose,
  onConfirm,
}: VoucherExchangeModalProps) {
  const [reasonKey, setReasonKey] = useState<VoucherExchangeReason>('produto_esgotado');
  const [customReason, setCustomReason] = useState('');
  const [search, setSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'dinheiro' | 'pix' | 'cartao'>('dinheiro');
  const [recordFinancialAdjustment, setRecordFinancialAdjustment] = useState(true);
  const [printNewVoucher, setPrintNewVoucher] = useState(true);

  useEffect(() => {
    if (!open) return;
    setReasonKey('produto_esgotado');
    setCustomReason('');
    setSearch('');
    setSelectedCategoryId('all');
    setSelectedProduct(null);
    setPaymentMethod('dinheiro');
    setRecordFinancialAdjustment(true);
    setPrintNewVoucher(true);
  }, [open, voucher?.id]);

  const orderedCategories = useMemo(() => sortCategoriesForVouchers(categories), [categories]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter(p => {
      if (p.active === false) return false;
      if (selectedCategoryId !== 'all' && p.categoryId !== selectedCategoryId) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.searchCode || '').toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q)
      );
    });
  }, [products, selectedCategoryId, search]);

  const priceDiff = voucher && selectedProduct
    ? computeVoucherExchangeDiff(voucher.unitPrice, Number(selectedProduct.price))
    : 0;

  const canConfirm =
    Boolean(voucher && selectedProduct) &&
    !submitting &&
    (reasonKey !== 'outro' || Boolean(customReason.trim()));

  const handleConfirm = () => {
    if (!voucher || !selectedProduct || !canConfirm) return;
    const baseLabel = VOUCHER_EXCHANGE_REASONS.find(r => r.key === reasonKey)?.label || 'Troca';
    const detail = customReason.trim();
    const reasonText =
      reasonKey === 'outro'
        ? detail
        : detail
          ? `${baseLabel} — ${detail}`
          : baseLabel;

    onConfirm({
      newProduct: selectedProduct,
      reasonKey,
      reasonText,
      paymentMethod,
      recordFinancialAdjustment,
      printNewVoucher,
    });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !submitting) onClose(); }}>
      <DialogContent className="max-w-lg max-h-[90vh] flex flex-col overflow-hidden p-0 gap-0">
        <DialogHeader className="px-5 pt-5 pb-3 border-b shrink-0">
          <DialogTitle className="flex items-center gap-2 text-base">
            <ArrowLeftRight className="h-4 w-4 text-primary" />
            Trocar Produto da Ficha
          </DialogTitle>
          <DialogDescription className="text-xs">
            A ficha anterior será cancelada e uma nova ficha será emitida com o produto escolhido.
          </DialogDescription>
          {voucher && (
            <div className="mt-2 rounded-md border bg-muted/50 px-3 py-2 flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0 truncate">
                <span className="font-mono font-bold text-primary mr-2">{voucher.code}</span>
                <span className="font-semibold text-foreground">{voucher.productName}</span>
              </div>
              <span className="font-bold text-foreground tabular-nums shrink-0">
                R$ {fmt(voucher.unitPrice)}
              </span>
            </div>
          )}
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* 1. Motivo da troca */}
          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              1. Motivo da troca
            </Label>
            <div className="flex flex-wrap gap-1.5">
              {VOUCHER_EXCHANGE_REASONS.map(opt => (
                <Button
                  key={opt.key}
                  type="button"
                  size="sm"
                  variant={reasonKey === opt.key ? 'default' : 'outline'}
                  className="h-8 text-xs"
                  onClick={() => setReasonKey(opt.key)}
                >
                  {opt.label}
                </Button>
              ))}
            </div>
            <Input
              value={customReason}
              onChange={(e) => setCustomReason(e.target.value)}
              placeholder={reasonKey === 'outro' ? 'Descreva o motivo da troca *' : 'Observação / detalhe (opcional)'}
              className="h-9 text-xs"
            />
          </div>

          {/* 2. Escolher novo produto */}
          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              2. Escolher novo produto
            </Label>
            <div className="relative">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar produto substituto..."
                className="pl-9 pr-9 h-9 text-xs"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Limpar busca"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={selectedCategoryId === 'all' ? 'default' : 'outline'}
                onClick={() => setSelectedCategoryId('all')}
                className="h-7 text-[11px] px-2.5"
              >
                Todas
              </Button>
              {orderedCategories.map(cat => (
                <Button
                  key={cat.id}
                  type="button"
                  size="sm"
                  variant={selectedCategoryId === cat.id ? 'default' : 'outline'}
                  onClick={() => setSelectedCategoryId(cat.id)}
                  className="h-7 text-[11px] px-2.5"
                >
                  {cat.name}
                </Button>
              ))}
            </div>

            <div className="max-h-56 overflow-y-auto rounded-lg border divide-y">
              {filteredProducts.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  Nenhum produto encontrado.
                </p>
              ) : (
                filteredProducts.map(prod => {
                  const isCurrent = Boolean(voucher && prod.id === voucher.productId);
                  const outOfStock = isProductOutOfStock(prod);
                  const isSelected = selectedProduct?.id === prod.id;
                  const diff = voucher
                    ? computeVoucherExchangeDiff(voucher.unitPrice, Number(prod.price))
                    : 0;
                  return (
                    <button
                      key={prod.id}
                      type="button"
                      disabled={isCurrent || outOfStock}
                      onClick={() => setSelectedProduct(prod)}
                      className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-xs transition-colors ${
                        isCurrent || outOfStock
                          ? 'opacity-50 cursor-not-allowed bg-muted/30'
                          : isSelected
                            ? 'bg-primary/10 text-foreground'
                            : 'hover:bg-muted/50'
                      }`}
                    >
                      <div className="min-w-0 flex items-center gap-2">
                        {isSelected && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                        <span className="font-semibold truncate">{prod.name}</span>
                        {isCurrent && (
                          <Badge variant="outline" className="text-[10px] shrink-0">
                            Atual
                          </Badge>
                        )}
                        {!isCurrent && outOfStock && (
                          <Badge variant="destructive" className="text-[10px] shrink-0">
                            Sem estoque
                          </Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {!isCurrent && !outOfStock && (
                          <Badge
                            variant={diff === 0 ? 'secondary' : diff > 0 ? 'default' : 'outline'}
                            className="text-[10px] tabular-nums"
                          >
                            {diff === 0
                              ? 'Mesmo valor'
                              : diff > 0
                                ? `+ R$ ${fmt(diff)}`
                                : `- R$ ${fmt(Math.abs(diff))}`}
                          </Badge>
                        )}
                        <span className="font-bold tabular-nums w-16 text-right">
                          R$ {fmt(prod.price)}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* 3. Resumo financeiro */}
          {voucher && selectedProduct && (
            <div className="rounded-lg border bg-muted/40 p-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Valor da ficha original</span>
                <span className="font-semibold tabular-nums">R$ {fmt(voucher.unitPrice)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Novo produto ({selectedProduct.name})</span>
                <span className="font-semibold tabular-nums">R$ {fmt(selectedProduct.price)}</span>
              </div>
              <div className="border-t pt-2">
                {priceDiff === 0 && (
                  <p className="font-semibold text-foreground">
                    Mesmo valor — sem diferença a cobrar ou devolver.
                  </p>
                )}
                {priceDiff > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between font-bold text-sm text-primary">
                      <span>Diferença a cobrar</span>
                      <span className="tabular-nums">+ R$ {fmt(priceDiff)}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {PAYMENT_OPTIONS.map(pm => (
                        <Button
                          key={pm.value}
                          type="button"
                          size="sm"
                          variant={paymentMethod === pm.value ? 'default' : 'outline'}
                          className="h-7 text-xs"
                          onClick={() => setPaymentMethod(pm.value)}
                        >
                          {pm.label}
                        </Button>
                      ))}
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <Label htmlFor="voucher-exchange-diff-switch" className="text-xs cursor-pointer">
                        Registrar diferença nas vendas/caixa
                      </Label>
                      <Switch
                        id="voucher-exchange-diff-switch"
                        checked={recordFinancialAdjustment}
                        onCheckedChange={setRecordFinancialAdjustment}
                      />
                    </div>
                  </div>
                )}
                {priceDiff < 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between font-bold text-sm text-destructive">
                      <span>Diferença a devolver ao cliente</span>
                      <span className="tabular-nums">R$ {fmt(Math.abs(priceDiff))}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <Label htmlFor="voucher-exchange-refund-switch" className="text-xs cursor-pointer">
                        Registrar saída no caixa (devolução em dinheiro)
                      </Label>
                      <Switch
                        id="voucher-exchange-refund-switch"
                        checked={recordFinancialAdjustment}
                        onCheckedChange={setRecordFinancialAdjustment}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 4. Impressão */}
          <div className="flex items-center justify-between gap-2 rounded-lg border p-2.5">
            <Label htmlFor="voucher-exchange-print-switch" className="text-xs cursor-pointer flex items-center gap-1.5">
              <Printer className="h-3.5 w-3.5 text-muted-foreground" />
              Imprimir nova ficha automaticamente
            </Label>
            <Switch
              id="voucher-exchange-print-switch"
              checked={printNewVoucher}
              onCheckedChange={setPrintNewVoucher}
            />
          </div>
        </div>

        <DialogFooter className="px-5 py-3 border-t bg-muted/20 gap-2 sm:gap-2 shrink-0">
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button type="button" onClick={handleConfirm} disabled={!canConfirm} className="gap-1.5 font-bold">
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            Confirmar Troca
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
