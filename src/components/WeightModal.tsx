import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { fmt } from '@/lib/utils';
import {
  type WeightUnit,
  calculateWeightedPrice,
  formatWeightGrams,
  formatWeightInputValue,
  formatWeightKg,
  parseWeightToKg,
} from '@/lib/weight';

interface WeightModalProps {
  open: boolean;
  onClose: () => void;
  productName: string;
  pricePerKg: number;
  initialWeightKg?: number;
  allowCustomize?: boolean;
  onConfirm: (weightKg: number, options?: { openCustomize?: boolean }) => void;
}

const QUICK_WEIGHTS_KG = [
  { label: '200g', kg: 0.2 },
  { label: '300g', kg: 0.3 },
  { label: '500g', kg: 0.5 },
  { label: '1kg', kg: 1 },
] as const;

export function WeightModal({
  open,
  onClose,
  productName,
  pricePerKg,
  initialWeightKg,
  allowCustomize = false,
  onConfirm,
}: WeightModalProps) {
  const [unit, setUnit] = useState<WeightUnit>('g');
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const weightKg = parseWeightToKg(value, unit);
  const total = calculateWeightedPrice(weightKg, pricePerKg);

  const focusInput = useCallback(() => {
    setTimeout(() => inputRef.current?.focus(), 0);
  }, []);

  const handleUnitChange = useCallback(
    (nextUnit: WeightUnit) => {
      if (nextUnit === unit) return;
      const converted = formatWeightInputValue(weightKg, nextUnit);
      setUnit(nextUnit);
      setValue(converted);
      focusInput();
    },
    [unit, weightKg, focusInput],
  );

  const handleDigit = useCallback(
    (d: string) => {
      setValue(prev => {
        if (unit === 'g') {
          const next = prev + d;
          return /^\d{0,6}$/.test(next) ? next : prev;
        }
        if (d === '.' && prev.includes('.')) return prev;
        const next = prev + d;
        return /^\d{0,3}\.?\d{0,3}$/.test(next) ? next : prev;
      });
      focusInput();
    },
    [unit, focusInput],
  );

  const handlePreset = useCallback(
    (presetKg: number) => {
      setValue(formatWeightInputValue(presetKg, unit));
      focusInput();
    },
    [unit, focusInput],
  );

  const handleConfirm = useCallback(
    (openCustomize = false) => {
      const kg = parseWeightToKg(value, unit);
      if (kg > 0) {
        onConfirm(kg, openCustomize ? { openCustomize: true } : undefined);
        setValue('');
        onClose();
      }
    },
    [value, unit, onConfirm, onClose],
  );

  const handleClose = useCallback(() => {
    setValue('');
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (open) {
      if (initialWeightKg && initialWeightKg > 0) {
        const nextUnit: WeightUnit = initialWeightKg >= 1 ? 'kg' : 'g';
        setUnit(nextUnit);
        setValue(formatWeightInputValue(initialWeightKg, nextUnit));
      } else {
        setUnit('g');
        setValue('');
      }
      setTimeout(() => inputRef.current?.focus(), 150);
    }
  }, [open, initialWeightKg]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (unit === 'g') {
      const raw = e.target.value.replace(/\D/g, '');
      if (/^\d{0,6}$/.test(raw)) {
        setValue(raw);
      }
      return;
    }
    const raw = e.target.value.replace(',', '.');
    if (/^\d{0,3}\.?\d{0,3}$/.test(raw)) {
      setValue(raw);
    }
  };

  const displayValue = unit === 'kg' ? value.replace('.', ',') : value;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleConfirm(false);
    }
  };

  const keypadKeys =
    unit === 'g'
      ? ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', '']
      : ['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', ''];

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) handleClose(); }}>
      <DialogContent data-finder-overlay-above className="max-w-xs z-[110]">
        <DialogHeader>
          <DialogTitle className="text-center leading-tight">{productName}</DialogTitle>
        </DialogHeader>
        <p className="text-center text-sm font-medium text-muted-foreground -mt-2">
          R$ {fmt(pricePerKg)}/kg
        </p>

        {/* Unit toggle */}
        <div
          className="grid grid-cols-2 rounded-lg border border-border bg-muted/60 p-0.5 text-xs font-semibold"
          role="group"
          aria-label="Unidade de peso"
        >
          <button
            type="button"
            onClick={() => handleUnitChange('g')}
            className={`rounded-md py-1.5 transition-colors ${
              unit === 'g'
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Gramas (g)
          </button>
          <button
            type="button"
            onClick={() => handleUnitChange('kg')}
            className={`rounded-md py-1.5 transition-colors ${
              unit === 'kg'
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Quilos (kg)
          </button>
        </div>

        {/* Live display panel */}
        <div
          className="bg-muted rounded-lg p-4 text-center cursor-text"
          onClick={() => inputRef.current?.focus()}
        >
          <div className="flex items-baseline justify-center gap-1.5">
            <input
              ref={inputRef}
              type="text"
              inputMode={unit === 'g' ? 'numeric' : 'decimal'}
              value={displayValue}
              onChange={handleInputChange}
              onKeyDown={handleKeyDown}
              placeholder={unit === 'g' ? '0' : '0,000'}
              className="text-3xl font-bold text-foreground bg-transparent border-none outline-none text-center w-32 appearance-none tabular-nums"
              autoComplete="off"
              aria-label={unit === 'g' ? 'Peso em gramas' : 'Peso em quilos'}
            />
            <span className="text-lg font-semibold text-muted-foreground">{unit}</span>
          </div>
          {weightKg > 0 && (
            <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
              = {unit === 'g' ? formatWeightKg(weightKg) : formatWeightGrams(weightKg)}
            </p>
          )}
          <p className="text-xl font-extrabold text-primary mt-1.5 tabular-nums">
            R$ {fmt(total)}
          </p>
          <p className="text-[10px] text-muted-foreground mt-1">
            Digite o peso no teclado ou use os botões
          </p>
        </div>

        {/* Quick-weight presets */}
        <div className="grid grid-cols-4 gap-1.5">
          {QUICK_WEIGHTS_KG.map(preset => (
            <Button
              key={preset.label}
              type="button"
              variant="secondary"
              size="sm"
              className="h-8 text-xs font-bold px-1"
              onClick={() => handlePreset(preset.kg)}
              tabIndex={-1}
            >
              {preset.label}
            </Button>
          ))}
        </div>

        {/* Numeric keypad */}
        <div className="grid grid-cols-3 gap-2">
          {keypadKeys.map((d, i) =>
            d !== '' ? (
              <Button
                key={i}
                type="button"
                variant="outline"
                className="h-11 text-lg font-semibold"
                onClick={() => handleDigit(d === ',' ? '.' : d)}
                tabIndex={-1}
              >
                {d}
              </Button>
            ) : (
              <Button
                key={i}
                type="button"
                variant="ghost"
                className="h-11 text-sm"
                onClick={() => {
                  setValue('');
                  focusInput();
                }}
                tabIndex={-1}
              >
                Limpar
              </Button>
            ),
          )}
        </div>

        {allowCustomize && (
          <Button
            type="button"
            variant="outline"
            className="w-full h-10 text-xs font-semibold"
            onClick={() => handleConfirm(true)}
            disabled={weightKg <= 0}
          >
            Obs / Adicionais
          </Button>
        )}

        <div className="flex gap-2">
          <Button type="button" variant="outline" className="flex-1 h-11" onClick={handleClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            className="flex-1 h-11"
            onClick={() => handleConfirm(false)}
            disabled={weightKg <= 0}
          >
            Confirmar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
