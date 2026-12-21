import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useStore } from '@/contexts/StoreContext';
import { usePrinter } from '@/hooks/use-printer';
import { sectorLabel, buildSectorOptions, PRINT_SECTOR_OPTIONS } from '@/lib/print-sectors';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import type { CategoryPizzaSize, ProductCategory } from '@/types';
import { DEFAULT_PIZZA_SIZES, getCategoryPizzaSizes, isPizzaOrCalzoneCategory, isPizzaOrCalzoneName } from '@/lib/pizza';

const emptyCategoryForm = {
  name: '',
  printSector: 'cozinha',
  flavorRequired: false,
  flavorMin: '',
  flavorMax: '',
  isPizzaCategory: false,
  pizzaSizes: [...DEFAULT_PIZZA_SIZES] as CategoryPizzaSize[],
};

const toLimit = (v: string) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
};

interface CategoryFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingCategory?: ProductCategory | null;
  onSaved?: (category: ProductCategory) => void;
}

export function CategoryFormModal({
  open,
  onOpenChange,
  editingCategory = null,
  onSaved,
}: CategoryFormModalProps) {
  const { user } = useAuth();
  const { slug: routeSlug } = useParams<{ slug?: string }>();
  const effectiveTenantSlug = routeSlug || user?.tenantSlug;
  const { categories, setCategories } = useStore();
  const { printers } = usePrinter();
  const sectorOptions = buildSectorOptions(printers);

  const [form, setForm] = useState(emptyCategoryForm);
  const [limitError, setLimitError] = useState('');

  const editingId = editingCategory?.id ?? null;

  useEffect(() => {
    if (!open) return;
    setLimitError('');
    if (editingCategory) {
      setForm({
        name: editingCategory.name,
        printSector: editingCategory.printSector || 'cozinha',
        flavorRequired: !!editingCategory.flavorRequired,
        flavorMin: editingCategory.flavorMin != null ? String(editingCategory.flavorMin) : '',
        flavorMax: editingCategory.flavorMax != null ? String(editingCategory.flavorMax) : '',
        isPizzaCategory: isPizzaOrCalzoneCategory(editingCategory),
        pizzaSizes: [...getCategoryPizzaSizes(editingCategory, effectiveTenantSlug)],
      });
    } else {
      setForm({
        ...emptyCategoryForm,
        pizzaSizes: getCategoryPizzaSizes({ id: '', name: 'Pizzas', isPizzaCategory: true }, effectiveTenantSlug),
      });
    }
  }, [open, editingCategory, effectiveTenantSlug]);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const catName = form.name.trim();

    if (!catName) {
      toast.error('Informe o nome da categoria.');
      return;
    }

    const duplicate = categories.some(
      c => c.name.toLowerCase() === catName.toLowerCase() && c.id !== editingId
    );
    if (duplicate) {
      toast.error(`A categoria "${catName}" já existe.`);
      return;
    }

    const flavorMin = toLimit(form.flavorMin);
    const flavorMax = toLimit(form.flavorMax);
    if ((flavorMin != null && flavorMin < 0) || (flavorMax != null && flavorMax < 1) || (flavorMin != null && flavorMax != null && flavorMin > flavorMax)) {
      setLimitError('O mínimo não pode ser maior que o máximo, e o máximo deve ser pelo menos 1.');
      return;
    }
    setLimitError('');

    const validSizes = form.isPizzaCategory
      ? form.pizzaSizes
          .map(s => ({
            id: s.id.trim() || s.name.trim().slice(0, 3).toUpperCase(),
            name: s.name.trim(),
            maxFlavors: Math.max(1, Math.min(4, Number(s.maxFlavors) || 1)),
          }))
          .filter(s => s.id && s.name)
      : undefined;

    if (form.isPizzaCategory && (!validSizes || validSizes.length === 0)) {
      toast.error('Cadastre pelo menos um tamanho para a categoria de Pizza/Calzone.');
      return;
    }

    const limits = {
      flavorRequired: form.flavorRequired,
      flavorMin,
      flavorMax,
      isPizzaCategory: form.isPizzaCategory,
      pizzaSizes: validSizes,
    };

    let savedCategory: ProductCategory;

    if (editingCategory) {
      savedCategory = {
        ...editingCategory,
        name: catName,
        printSector: form.printSector || 'cozinha',
        ...limits,
      };
      setCategories(prev =>
        prev.map(c => (c.id === editingCategory.id ? savedCategory : c))
      );
      toast.success(`Categoria "${catName}" atualizada com sucesso!`);
    } else {
      savedCategory = {
        id: crypto.randomUUID(),
        name: catName,
        printSector: form.printSector || 'cozinha',
        orderIndex: categories.length,
        ...limits,
      };
      setCategories(prev => [...prev, savedCategory]);
      toast.success(`Categoria "${catName}" criada com sucesso!`);
    }

    onSaved?.(savedCategory);
    onOpenChange(false);
    setForm(emptyCategoryForm);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {editingId ? 'Editar Categoria' : 'Nova Categoria'}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={save} className="space-y-4 pt-1">
          <div className="space-y-1.5">
            <Label htmlFor="category-name">Nome da Categoria *</Label>
            <Input
              id="category-name"
              autoFocus
              value={form.name}
              onChange={e => {
                const name = e.target.value;
                setForm(f => ({
                  ...f,
                  name,
                  ...(!editingId && isPizzaOrCalzoneName(name) ? { isPizzaCategory: true } : {}),
                }));
              }}
              placeholder="Ex: Lanches, Bebidas, Pizzas..."
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="category-sector">Setor de Impressão Padrão</Label>
            <select
              id="category-sector"
              className="w-full h-10 rounded-md border bg-background px-3 text-sm focus:ring-2 focus:ring-primary focus:outline-none"
              value={form.printSector}
              onChange={e => setForm(f => ({ ...f, printSector: e.target.value }))}
            >
              {PRINT_SECTOR_OPTIONS.filter(o => o.key !== 'none').map(o => (
                <option key={o.key} value={o.key}>
                  {sectorLabel(o.key)}
                </option>
              ))}
              {sectorOptions
                .filter(o => !PRINT_SECTOR_OPTIONS.some(p => p.key === o.key))
                .map(o => (
                  <option key={o.key} value={o.key}>
                    {o.label}
                  </option>
                ))}
              <option value="none">Não imprimir comandas</option>
            </select>
            <p className="text-[11px] text-muted-foreground">
              Os produtos cadastrados nesta categoria utilizarão este setor por padrão, a menos que especificado individualmente.
            </p>
          </div>

          <div className="space-y-3 rounded-md border p-3 bg-muted/10">
            <div className="flex items-center justify-between gap-3">
              <div>
                <Label htmlFor="category-pizza-mode" className="font-semibold">
                  Modo Pizzaria / Calzone (Tamanhos e Múltiplos Sabores)
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  Ativa a etapa de seleção de Tamanho e Quantidade de Sabores (1 a 4) com checkboxes no pedido.
                </p>
              </div>
              <Switch
                id="category-pizza-mode"
                checked={form.isPizzaCategory}
                onCheckedChange={v =>
                  setForm(f => ({
                    ...f,
                    isPizzaCategory: v,
                    pizzaSizes:
                      f.pizzaSizes.length > 0
                        ? f.pizzaSizes
                        : getCategoryPizzaSizes(
                            { id: '', name: f.name || 'Pizzas', isPizzaCategory: true },
                            effectiveTenantSlug,
                          ),
                  }))
                }
              />
            </div>

            {form.isPizzaCategory && (
              <div className="space-y-2 pt-2 border-t border-border/60">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold">Tamanhos e Limite de Sabores Padrão</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs gap-1"
                    onClick={() =>
                      setForm(f => ({
                        ...f,
                        pizzaSizes: [
                          ...f.pizzaSizes,
                          { id: `T${f.pizzaSizes.length + 1}`, name: '', maxFlavors: 2 },
                        ],
                      }))
                    }
                  >
                    <Plus className="h-3 w-3" /> Adicionar Tamanho
                  </Button>
                </div>
                <div className="space-y-1.5">
                  {form.pizzaSizes.map((sz, idx) => (
                    <div key={idx} className="grid grid-cols-[64px_1fr_110px_32px] gap-1.5 items-center">
                      <Input
                        value={sz.id}
                        placeholder="Sigla"
                        className="h-8 text-xs font-bold uppercase text-center"
                        onChange={e => {
                          const val = e.target.value.toUpperCase();
                          setForm(f => ({
                            ...f,
                            pizzaSizes: f.pizzaSizes.map((s, i) => (i === idx ? { ...s, id: val } : s)),
                          }));
                        }}
                      />
                      <Input
                        value={sz.name}
                        placeholder="Ex: Grande (G)"
                        className="h-8 text-xs"
                        onChange={e => {
                          const val = e.target.value;
                          setForm(f => ({
                            ...f,
                            pizzaSizes: f.pizzaSizes.map((s, i) => (i === idx ? { ...s, name: val } : s)),
                          }));
                        }}
                      />
                      <select
                        aria-label={`Máximo de sabores para ${sz.name || sz.id}`}
                        value={sz.maxFlavors}
                        onChange={e => {
                          const maxFlavors = Number(e.target.value) || 1;
                          setForm(f => ({
                            ...f,
                            pizzaSizes: f.pizzaSizes.map((s, i) => (i === idx ? { ...s, maxFlavors } : s)),
                          }));
                        }}
                        className="h-8 rounded-md border bg-background px-2 text-xs"
                      >
                        <option value={1}>Até 1 sabor</option>
                        <option value={2}>Até 2 sabores</option>
                        <option value={3}>Até 3 sabores</option>
                        <option value={4}>Até 4 sabores</option>
                      </select>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-destructive"
                        disabled={form.pizzaSizes.length <= 1}
                        onClick={() =>
                          setForm(f => ({
                            ...f,
                            pizzaSizes: f.pizzaSizes.filter((_, i) => i !== idx),
                          }))
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-3 rounded-md border p-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <Label htmlFor="category-flavor-required">Sabores obrigatórios</Label>
                <p className="text-[11px] text-muted-foreground">Exige que o atendente escolha sabores</p>
              </div>
              <Switch id="category-flavor-required" checked={form.flavorRequired} onCheckedChange={v => setForm(f => ({ ...f, flavorRequired: v }))} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="category-flavor-min">Mínimo</Label>
                <Input id="category-flavor-min" type="number" min={0} inputMode="numeric" placeholder="Sem limite" value={form.flavorMin} onChange={e => setForm(f => ({ ...f, flavorMin: e.target.value }))} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="category-flavor-max">Máximo</Label>
                <Input id="category-flavor-max" type="number" min={1} inputMode="numeric" placeholder="Sem limite" value={form.flavorMax} onChange={e => setForm(f => ({ ...f, flavorMax: e.target.value }))} />
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">Quantidade de sabores por item. Deixe vazio para não limitar.</p>
            {limitError && <p className="text-xs font-medium text-destructive">{limitError}</p>}
          </div>

          <DialogFooter className="gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit">
              {editingId ? 'Salvar Alterações' : 'Cadastrar Categoria'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
