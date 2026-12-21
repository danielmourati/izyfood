import { useEffect, useRef } from 'react';
import { Brush, Check, ChevronLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CurrencyInput } from '@/components/ui/currency-input';
import { Label } from '@/components/ui/label';
import { fmt, formatBRLInput, parseBRLInput } from '@/lib/utils';

interface PixPaymentViewProps {
  value: string;
  remaining: number;
  onValueChange: (value: string) => void;
  onBack: () => void;
  onConfirm: () => void;
  hideQuickAmounts?: boolean;
}

export function PixPaymentView({ value, remaining, onValueChange, onBack, onConfirm, hideQuickAmounts = false }: PixPaymentViewProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div className="mx-auto w-full max-w-lg space-y-5 bg-card p-3 text-card-foreground sm:p-6">
      <h4 className="text-center text-lg font-extrabold">Pagamento por PIX</h4>

      <div className="space-y-3 rounded-md border border-border bg-background p-3">
        <Label htmlFor="pix-payment-amount" className="block text-sm font-semibold">Valor no PIX</Label>
        <CurrencyInput
          id="pix-payment-amount"
          ref={inputRef}
          value={value}
          onValueChange={onValueChange}
          className="h-16 border-2 border-primary bg-primary/10 text-center text-2xl md:text-2xl font-extrabold text-primary focus-visible:ring-primary"
        />
        {!hideQuickAmounts && (
          <Button
            type="button"
            variant="outline"
            className="h-auto min-h-11 w-full whitespace-normal font-bold"
            onClick={() => onValueChange(formatBRLInput(remaining))}
          >
            R$ {fmt(remaining)} (Faltando)
          </Button>
        )}
      </div>

      {!hideQuickAmounts && (
        <>
          <div className="grid grid-cols-2 gap-2">
            {[2, 5, 10, 20, 50, 100].map(amount => (
              <Button
                key={amount}
                type="button"
                variant="outline"
                className="h-12 bg-muted/40 text-lg font-extrabold"
                onClick={event => onValueChange(formatBRLInput(event.shiftKey ? parseBRLInput(value) + amount : amount))}
              >
                {fmt(amount)}
              </Button>
            ))}
          </div>

          <Button type="button" variant="ghost" size="sm" onClick={() => onValueChange(formatBRLInput(0))}>
            <Brush className="mr-2 h-4 w-4" /> Limpar
          </Button>
        </>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
        <Button type="button" variant="outline" onClick={onBack}>
          <ChevronLeft className="mr-1 h-4 w-4" /> Voltar
        </Button>
        <Button type="button" className="h-auto min-h-10 whitespace-normal" onClick={onConfirm}>
          <Check className="mr-1 h-4 w-4 shrink-0" /> Confirmar Pagamento PIX
        </Button>
      </div>
    </div>
  );
}