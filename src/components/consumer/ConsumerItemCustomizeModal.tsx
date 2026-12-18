import React, { useState, useEffect, useMemo } from 'react';
import { useEscapeLayer } from '@/lib/escape-stack';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Minus, Plus, Check, ChevronLeft, X } from 'lucide-react';
import { Product, OrderItem, SelectedComplement, ProductNoteOption } from '@/types';
import { useStore } from '@/contexts/StoreContext';
import { fmt, isBorderOption, isObservationOption, isPriorityObservationOption, sortAllAdditionalsFirst, sortObservationsFirst } from '@/lib/utils';
import { getFlavorLimitState, getPreselectedFlavorsForProduct as basePreselect, tenantAllowsFlavorPreselect } from '@/lib/flavor-limits';
import {
  type WeightUnit,
  calculateWeightedItemSubtotal,
  formatWeightInputValue,
  isWeightedProduct,
  parseWeightToKg,
} from '@/lib/weight';
import { useAuth } from '@/contexts/AuthContext';

interface ConsumerItemCustomizeModalProps {
  open: boolean;
  onClose: () => void;
  product: Product | null;
  itemToEdit?: OrderItem | null;
  initialComplements?: SelectedComplement[];
  initialWeightKg?: number;
  onConfirm: (payload: {
    quantity: number;
    weight?: number;
    selectedNotes: string[];
    otherNotes: string;
    selectedComplements: SelectedComplement[];
  }) => void;
}

export function ConsumerItemCustomizeModal({
  open,
  onClose,
  product,
  itemToEdit,
  initialComplements,
  initialWeightKg,
  onConfirm,
}: ConsumerItemCustomizeModalProps) {
  const { noteOptions, categories } = useStore();
  const { user } = useAuth();
  const allowPreselect = tenantAllowsFlavorPreselect(user?.tenantSlug);
  const getPreselectedFlavorsForProduct: typeof basePreselect = (...args) => allowPreselect ? basePreselect(...args) : [];
  const [quantity, setQuantity] = useState<number>(1);
  const [weightUnit, setWeightUnit] = useState<WeightUnit>('g');
  const [weightInput, setWeightInput] = useState<string>('');
  const [selectedObs, setSelectedObs] = useState<string[]>([]);
  const [otherNotes, setOtherNotes] = useState<string>('');
  const [complements, setComplements] = useState<SelectedComplement[]>([]);

  const categoryId = product?.categoryId;
  const category = useMemo(() => (categories ?? []).find(c => c.id === categoryId), [categories, categoryId]);

  const preselectedComplements = useMemo(
    () => getPreselectedFlavorsForProduct(product, noteOptions, category),
    [product, noteOptions, category]
  );
  const preselectedFlavorCount = useMemo(
    () => preselectedComplements.filter(c => c.classification === 'flavor').reduce((s, c) => s + (c.quantity || 1), 0),
    [preselectedComplements]
  );

  const availableNotes = useMemo(() => {
    const raw = noteOptions.filter(
      o => o.active && isObservationOption(o) && (!categoryId || o.categoryIds.includes(categoryId))
    );
    const seen = new Set<string>();
    const unique = raw.filter(o => {
      const key = o.name.trim().toLocaleLowerCase('pt-BR');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return sortObservationsFirst(unique);
  }, [noteOptions, categoryId]);

  const availableComplements = useMemo(() => {
    return sortAllAdditionalsFirst(noteOptions.filter(
      o => o.active && o.type === 'complement' && !isObservationOption(o) && (!categoryId || o.categoryIds.includes(categoryId))
    ));
  }, [noteOptions, categoryId]);

  useEscapeLayer(open, onClose);

  useEffect(() => {
    if (open) {
      const seedWeight = itemToEdit?.weight ?? initialWeightKg;
      if (seedWeight && seedWeight > 0) {
        const nextUnit: WeightUnit = seedWeight >= 1 ? 'kg' : 'g';
        setWeightUnit(nextUnit);
        setWeightInput(formatWeightInputValue(seedWeight, nextUnit));
      } else {
        setWeightUnit('g');
        setWeightInput('');
      }
      if (itemToEdit) {
        setQuantity(itemToEdit.quantity || 1);
        const existing = itemToEdit.selectedComplements || [];
        const migratedNotes = existing
          .filter(c => isObservationOption(c))
          .map(c => c.name);
        const initialNotes = Array.from(new Set([...(itemToEdit.selectedNotes || []), ...migratedNotes]));
        setSelectedObs(initialNotes);
        setOtherNotes(itemToEdit.otherNotes || '');
        const remaining = existing.filter(c => !isObservationOption(c));
        setComplements(remaining.length > 0 ? remaining : (existing.length > 0 ? [] : getPreselectedFlavorsForProduct(product, noteOptions, category)));
      } else {
        setQuantity(1);
        setSelectedObs([]);
        setOtherNotes('');
        setComplements(initialComplements && initialComplements.length > 0 ? initialComplements : getPreselectedFlavorsForProduct(product, noteOptions, category));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, itemToEdit?.id, product?.id, initialComplements, initialWeightKg]);

  if (!open || !product) return null;

  const toggleObs = (name: string) => {
    setSelectedObs(prev =>
      prev.includes(name) ? prev.filter(n => n !== name) : [...prev, name]
    );
  };

  const toSavedClassification = (cls?: string): SelectedComplement['classification'] =>
    cls === 'flavor' ? 'flavor' : cls === 'border' ? 'border' : cls ? 'additional' : undefined;

  const updateCompQty = (comp: ProductNoteOption, delta: number) => {
    setComplements(prev => {
      const same = (c: { name: string; classification?: string }) => sameComp(c, comp);
      const existing = prev.find(same);
      if (existing) {
        const newQty = existing.quantity + delta;
        if (newQty <= 0) return prev.filter(c => !same(c));
        return prev.map(c => same(c) ? { ...c, quantity: newQty } : c);
      } else {
        if (delta <= 0) return prev;
        const savedCls = toSavedClassification(comp.classification);
        return [...prev, { name: comp.name, price: comp.price, quantity: delta, ...(savedCls ? { classification: savedCls } : {}) }];
      }
    });
  };

  const sameComp = (c: { name: string; classification?: string }, o: { name: string; classification?: string }) =>
    c.name === o.name && (c.classification === 'flavor') === (o.classification === 'flavor');
  const getCompQty = (name: string, cls?: string) => {
    return complements.find(c => sameComp(c, { name, classification: cls }))?.quantity || 0;
  };
  // "both" options appear in the flavor list and in the additional lists; each use snapshots its group.
  const asAdditional = availableComplements.filter(c => c.classification !== 'flavor')
    .map(c => {
      if (c.classification === 'both') return { ...c, classification: 'additional' as const };
      if (isBorderOption(c)) return { ...c, classification: 'border' as const };
      return c;
    });

  const borderOptions = asAdditional.filter(c => c.classification === 'border');
  const freeBorders = borderOptions.filter(c => !(c.price > 0));
  const paidBorders = borderOptions.filter(c => c.price > 0);

  const nonBorderAdditional = asAdditional.filter(c => c.classification !== 'border');
  const freeOptions = sortAllAdditionalsFirst(
    nonBorderAdditional.filter(c => !(c.price > 0))
  );
  const paidOptions = nonBorderAdditional.filter(c => c.price > 0);
  const catalogFlavorOptions = availableComplements.filter(c => c.classification === 'flavor' || c.classification === 'both')
    .map(c => ({ ...c, classification: 'flavor' as const }));
  const customFlavorOptions: ProductNoteOption[] = complements
    .filter(c => c.classification === 'flavor' && !catalogFlavorOptions.some(o => o.name === c.name))
    .map((c, idx) => ({
      id: `assembled-flavor-${idx}-${c.name}`,
      name: c.name,
      price: c.price || 0,
      type: 'complement' as const,
      classification: 'flavor' as const,
      active: true,
      categoryIds: categoryId ? [categoryId] : [],
    }));
  const flavorOptions = [...customFlavorOptions, ...catalogFlavorOptions];
  const isFreeSelected = (opt: { name: string; type: string }) =>
    opt.type === 'note' ? selectedObs.includes(opt.name) : getCompQty(opt.name, (opt as ProductNoteOption).classification) > 0;
  const toggleFree = (opt: ProductNoteOption) => {
    if (opt.type === 'note') { toggleObs(opt.name); return; }
    const savedCls = toSavedClassification(opt.classification);
    setComplements(prev => prev.some(c => sameComp(c, opt))
      ? prev.filter(c => !sameComp(c, opt))
      : [...prev, { name: opt.name, price: 0, quantity: 1, ...(savedCls ? { classification: savedCls } : {}) }]);
  };
  const notesSelectedCount = availableNotes.filter(opt => selectedObs.includes(opt.name)).length;
  const freeBordersSelectedCount = freeBorders.filter(isFreeSelected).length;
  const paidBordersSelectedCount = paidBorders.filter(c => getCompQty(c.name, c.classification) > 0).length;
  const freeSelectedCount = freeOptions.filter(isFreeSelected).length;
  const paidSelectedCount = paidOptions.filter(c => getCompQty(c.name, c.classification) > 0).length;


  const isWeighted =
    isWeightedProduct(product) ||
    Boolean(itemToEdit?.weight && itemToEdit.weight > 0) ||
    Boolean(initialWeightKg && initialWeightKg > 0);
  const weightKg = isWeighted ? parseWeightToKg(weightInput, weightUnit) : 0;

  const flavorLimit = getFlavorLimitState(category, complements, product, preselectedFlavorCount, flavorOptions.length);
  const compsTotalUnit = complements.reduce((sum, c) => sum + c.price * c.quantity, 0);
  const unitPrice = (product.price || 0) + compsTotalUnit;
  const totalPrice = isWeighted
    ? calculateWeightedItemSubtotal(weightKg, product.price || 0, complements)
    : unitPrice * quantity;

  const handleWeightUnitSwitch = (nextUnit: WeightUnit) => {
    if (nextUnit === weightUnit) return;
    setWeightUnit(nextUnit);
    setWeightInput(formatWeightInputValue(weightKg, nextUnit));
  };

  const handleWeightInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (weightUnit === 'g') {
      const raw = e.target.value.replace(/\D/g, '');
      if (/^\d{0,6}$/.test(raw)) setWeightInput(raw);
      return;
    }
    const raw = e.target.value.replace(',', '.');
    if (/^\d{0,3}\.?\d{0,3}$/.test(raw)) setWeightInput(raw);
  };

  const handleSave = () => {
    if (!flavorLimit.canConfirm) return;
    if (isWeighted && weightKg <= 0) return;
    const sortedNotes = [...selectedObs].sort(
      (a, b) => Number(isPriorityObservationOption(b)) - Number(isPriorityObservationOption(a))
    );
    onConfirm({
      quantity: isWeighted ? 1 : quantity,
      ...(isWeighted ? { weight: weightKg } : {}),
      selectedNotes: sortedNotes,
      otherNotes: otherNotes.trim(),
      selectedComplements: complements,
    });
    onClose();
  };

  return (
    <div data-finder-overlay-above className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4 font-sans">
      <div className="bg-card text-card-foreground w-full max-w-4xl rounded-none sm:rounded-md shadow-2xl overflow-hidden border-0 sm:border border-border flex flex-col h-full sm:h-[90vh] sm:max-h-[700px] animate-in zoom-in-95 duration-150">

        {/* Title Bar */}
        <div className="bg-primary px-4 py-3 sm:py-2 flex justify-between items-center border-b border-border shrink-0">
          <span className="text-sm font-bold text-primary-foreground">Personalizar Item</span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Fechar personalização"
            className="h-8 w-8 text-primary-foreground hover:text-primary-foreground hover:bg-primary-foreground/15"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* Sub-header Bar (Quantity or Weight, Item Name, Total Price) */}
        <div className="bg-muted/30 px-4 py-3 border-b border-border flex items-center justify-between shrink-0 gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {isWeighted ? (
              <div className="flex items-center bg-background border border-input rounded overflow-hidden shrink-0">
                <input
                  type="text"
                  inputMode={weightUnit === 'g' ? 'numeric' : 'decimal'}
                  value={weightUnit === 'kg' ? weightInput.replace('.', ',') : weightInput}
                  onChange={handleWeightInputChange}
                  placeholder={weightUnit === 'g' ? '0' : '0,000'}
                  aria-label={weightUnit === 'g' ? 'Peso em gramas' : 'Peso em quilos'}
                  className="w-16 h-8 px-2 text-center font-bold text-sm text-foreground bg-transparent outline-none tabular-nums"
                />
                <div className="flex border-l border-input text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => handleWeightUnitSwitch('g')}
                    className={`px-2 h-8 transition-colors ${weightUnit === 'g' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}
                  >
                    g
                  </button>
                  <button
                    type="button"
                    onClick={() => handleWeightUnitSwitch('kg')}
                    className={`px-2 h-8 border-l border-input transition-colors ${weightUnit === 'kg' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted'}`}
                  >
                    kg
                  </button>
                </div>
              </div>
            ) : (
              /* Quantity Selector */
              <div className="flex items-center bg-background border border-input rounded">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setQuantity(q => Math.max(1, q - 1))}
                  className="w-8 h-8 rounded-none text-primary hover:bg-muted font-bold text-lg border-r border-input"
                >
                  <Minus className="h-4 w-4" />
                </Button>
                <span className="w-10 text-center font-bold text-base text-foreground">{quantity}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setQuantity(q => q + 1)}
                  className="w-8 h-8 rounded-none text-primary hover:bg-muted font-bold text-lg border-l border-input"
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            )}

            {/* Product Title */}
            <div className="min-w-0 max-w-md">
              <h2 className="text-sm sm:text-lg font-bold text-foreground truncate">{product.name}</h2>
              {isWeighted ? (
                <p className="text-xs font-medium text-muted-foreground truncate">
                  R$ {fmt(product.price)}/kg
                </p>
              ) : product.description ? (
                <p className="text-xs text-muted-foreground truncate">{product.description}</p>
              ) : null}
            </div>
          </div>

          {/* Price Tag */}
          <div className="text-right">
            <span className="text-lg sm:text-2xl font-extrabold text-primary drop-shadow-sm whitespace-nowrap">
              R$ {fmt(totalPrice)}
            </span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto bg-background p-3 space-y-3">
          <Accordion type="multiple" defaultValue={['notes', 'free-borders', 'paid-borders', 'flavors', 'free', 'paid']} className="space-y-2">
            {availableNotes.length > 0 && (
              <AccordionItem value="notes" className="border border-border rounded bg-card px-3">
                <AccordionTrigger className="py-3 text-sm font-bold hover:no-underline">
                  Observações{notesSelectedCount > 0 ? ` · ${notesSelectedCount}` : ''}
                </AccordionTrigger>
                <AccordionContent className="space-y-1 pb-3">
                  {availableNotes.map(opt => {
                    const checked = selectedObs.includes(opt.name);
                    return (
                      <button
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        key={opt.id}
                        onClick={() => toggleObs(opt.name)}
                        className={`w-full flex items-center gap-3 p-2 rounded text-left text-xs font-semibold border transition-colors ${checked ? 'bg-primary/15 border-primary' : 'bg-background border-border/60 hover:bg-muted'}`}
                      >
                        <span className={`h-4 w-4 shrink-0 rounded-full border-2 flex items-center justify-center ${checked ? 'border-primary' : 'border-muted-foreground'}`}>
                          {checked && <span className="h-2 w-2 rounded-full bg-primary" />}
                        </span>
                        <span className="text-foreground">{opt.name}</span>
                      </button>
                    );
                  })}
                </AccordionContent>
              </AccordionItem>
            )}
            <Input
              placeholder="Digite aqui outras observações..."
              value={otherNotes}
              onChange={e => setOtherNotes(e.target.value)}
              className="h-9 text-xs bg-background"
            />
            {flavorOptions.length > 0 && (
              <AccordionItem value="flavors" className="border border-border rounded bg-card px-3">
                <AccordionTrigger className="py-3 text-sm font-bold hover:no-underline">Sabores{flavorLimit.label ? ` — ${flavorLimit.label}` : ''}{flavorLimit.label ? <span className="ml-auto mr-2 text-xs font-medium text-muted-foreground">{flavorLimit.count}{flavorLimit.max != null ? ` de ${flavorLimit.max}` : ''}</span> : null}</AccordionTrigger>
                <AccordionContent className="space-y-1 pb-3">
                  {flavorOptions.map(opt => {
                    const qty = getCompQty(opt.name, opt.classification);
                    if (opt.price > 0) return (
                      <div key={opt.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                        <span className="min-w-0 break-words">{opt.name} <span className="text-primary">R$ {fmt(opt.price)}</span></span>
                        <div className="flex shrink-0 items-center gap-2">
                          <Button variant="ghost" size="icon" aria-label={`Diminuir ${opt.name}`} disabled={qty === 0} onClick={() => updateCompQty(opt, -1)}><Minus className="h-3 w-3" /></Button>
                          <span>{qty}</span>
                          <Button variant="ghost" size="icon" aria-label={`Aumentar ${opt.name}`} disabled={!flavorLimit.canAddMore} onClick={() => updateCompQty(opt, 1)}><Plus className="h-3 w-3" /></Button>
                        </div>
                      </div>
                    );
                    return (
                      <Button key={opt.id} variant="outline" role="radio" aria-checked={qty > 0} disabled={qty === 0 && !flavorLimit.canAddMore} onClick={() => toggleFree(opt)} className="w-full justify-start gap-3 whitespace-normal text-left text-xs">
                        <span className={`h-4 w-4 shrink-0 rounded-full border-2 ${qty > 0 ? 'border-primary bg-primary' : 'border-muted-foreground'}`} />
                        {opt.name}
                      </Button>
                    );
                  })}
                </AccordionContent>
              </AccordionItem>
            )}
            {freeBorders.length > 0 && (
              <AccordionItem value="free-borders" className="border border-border rounded bg-card px-3">
                <AccordionTrigger className="py-3 text-sm font-bold hover:no-underline">
                  Bordas (Grátis){freeBordersSelectedCount > 0 ? ` · ${freeBordersSelectedCount}` : ''}
                </AccordionTrigger>
                <AccordionContent className="space-y-1 pb-3">
                  {freeBorders.map(opt => {
                    const checked = isFreeSelected(opt);
                    return (
                      <button
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        key={opt.id}
                        onClick={() => toggleFree(opt)}
                        className={`w-full flex items-center gap-3 p-2 rounded text-left text-xs font-semibold border transition-colors ${checked ? 'bg-primary/15 border-primary' : 'bg-background border-border/60 hover:bg-muted'}`}
                      >
                        <span className={`h-4 w-4 shrink-0 rounded-full border-2 flex items-center justify-center ${checked ? 'border-primary' : 'border-muted-foreground'}`}>
                          {checked && <span className="h-2 w-2 rounded-full bg-primary" />}
                        </span>
                        <span className="text-foreground">{opt.name}</span>
                      </button>
                    );
                  })}
                </AccordionContent>
              </AccordionItem>
            )}
            {paidBorders.length > 0 && (
              <AccordionItem value="paid-borders" className="border border-border rounded bg-card px-3">
                <AccordionTrigger className="py-3 text-sm font-bold hover:no-underline">
                  Bordas (Pagas){paidBordersSelectedCount > 0 ? ` · ${paidBordersSelectedCount}` : ''}
                </AccordionTrigger>
                <AccordionContent className="space-y-1.5 pb-3">
                  {paidBorders.map(comp => {
                    const qty = getCompQty(comp.name, comp.classification);
                    return (
                      <div key={comp.id} className={`flex justify-between items-center gap-2 p-2 rounded text-xs border ${qty > 0 ? 'bg-primary/10 border-primary/50' : 'bg-background border-border/60'}`}>
                        <span className="font-semibold text-foreground min-w-0 truncate">{comp.name} <span className="text-primary">R$ {fmt(comp.price)}</span></span>
                        <div className="flex items-center bg-background border border-input rounded shrink-0">
                          <Button type="button" variant="ghost" size="icon" onClick={() => updateCompQty(comp, -1)} disabled={qty <= 0} className="w-7 h-7 rounded-none text-destructive disabled:opacity-30 border-r border-input">
                            <Minus className="h-3 w-3" />
                          </Button>
                          <span className="w-8 text-center font-bold text-foreground">{qty}</span>
                          <Button type="button" variant="ghost" size="icon" onClick={() => updateCompQty(comp, 1)} className="w-7 h-7 rounded-none text-success border-l border-input">
                            <Plus className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </AccordionContent>
              </AccordionItem>
            )}
            {freeOptions.length > 0 && (
              <AccordionItem value="free" className="border border-border rounded bg-card px-3">
                <AccordionTrigger className="py-3 text-sm font-bold hover:no-underline">
                  Adicionais (Grátis){freeSelectedCount > 0 ? ` · ${freeSelectedCount}` : ''}
                </AccordionTrigger>
                <AccordionContent className="space-y-1 pb-3">
                  {freeOptions.map(opt => {
                    const checked = isFreeSelected(opt);
                    return (
                      <button
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        key={opt.id}
                        onClick={() => toggleFree(opt)}
                        className={`w-full flex items-center gap-3 p-2 rounded text-left text-xs font-semibold border transition-colors ${checked ? 'bg-primary/15 border-primary' : 'bg-background border-border/60 hover:bg-muted'}`}
                      >
                        <span className={`h-4 w-4 shrink-0 rounded-full border-2 flex items-center justify-center ${checked ? 'border-primary' : 'border-muted-foreground'}`}>
                          {checked && <span className="h-2 w-2 rounded-full bg-primary" />}
                        </span>
                        <span className="text-foreground">{opt.name}</span>
                      </button>
                    );
                  })}
                </AccordionContent>
              </AccordionItem>
            )}
            {paidOptions.length > 0 && (
              <AccordionItem value="paid" className="border border-border rounded bg-card px-3">
                <AccordionTrigger className="py-3 text-sm font-bold hover:no-underline">
                  Adicionais (Pagos){paidSelectedCount > 0 ? ` · ${paidSelectedCount}` : ''}
                </AccordionTrigger>
                <AccordionContent className="space-y-1.5 pb-3">
                  {paidOptions.map(comp => {
                    const qty = getCompQty(comp.name, comp.classification);
                    return (
                      <div key={comp.id} className={`flex justify-between items-center gap-2 p-2 rounded text-xs border ${qty > 0 ? 'bg-primary/10 border-primary/50' : 'bg-background border-border/60'}`}>
                        <span className="font-semibold text-foreground min-w-0 truncate">{comp.name} <span className="text-primary">R$ {fmt(comp.price)}</span></span>
                        <div className="flex items-center bg-background border border-input rounded shrink-0">
                          <Button type="button" variant="ghost" size="icon" onClick={() => updateCompQty(comp, -1)} disabled={qty <= 0} className="w-7 h-7 rounded-none text-destructive disabled:opacity-30 border-r border-input">
                            <Minus className="h-3 w-3" />
                          </Button>
                          <span className="w-8 text-center font-bold text-foreground">{qty}</span>
                          <Button type="button" variant="ghost" size="icon" onClick={() => updateCompQty(comp, 1)} className="w-7 h-7 rounded-none text-success border-l border-input">
                            <Plus className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </AccordionContent>
              </AccordionItem>
            )}
          </Accordion>
          {availableNotes.length === 0 && freeBorders.length === 0 && paidBorders.length === 0 && freeOptions.length === 0 && paidOptions.length === 0 && flavorOptions.length === 0 && (
            <p className="text-xs text-muted-foreground italic p-3 text-center">Nenhum adicional disponível</p>
          )}
        </div>

        {/* Footer Action Buttons */}
        <div className="bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-border grid grid-cols-2 gap-2 shrink-0 shadow-[0_-4px_12px_hsl(var(--foreground)/0.08)]">
          <Button
            variant="outline"
            onClick={onClose}
            className="w-full bg-secondary hover:bg-secondary/80 text-secondary-foreground text-sm h-12 px-4 flex items-center gap-1.5 font-bold border-border"
          >
            <ChevronLeft className="h-4 w-4" /> VOLTAR
          </Button>

          {flavorLimit.missingMessage && <span className="self-center text-xs font-medium text-destructive">{flavorLimit.missingMessage}</span>}
          <Button
            onClick={handleSave}
            disabled={!flavorLimit.canConfirm || (isWeighted && weightKg <= 0)}
            className="w-full bg-success hover:bg-success/90 text-success-foreground text-sm h-12 px-5 flex items-center gap-2 font-bold shadow-md active:scale-95 transition-all"
          >
            <Check className="h-4 w-4 stroke-[3]" /> OK
          </Button>
        </div>
      </div>
    </div>
  );
}
