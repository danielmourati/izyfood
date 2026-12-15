import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useStore } from '@/contexts/StoreContext';
import { usePrinter } from '@/hooks/use-printer';
import { useTenantNavigate } from '@/hooks/use-tenant-navigate';
import { sectorLabel, buildSectorOptions, PRINT_SECTOR_OPTIONS } from '@/lib/print-sectors';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import {
  Layers, Plus, Pencil, Trash2, ArrowUp, ArrowDown, Search, UtensilsCrossed, Printer, AlertTriangle, ExternalLink, X
} from 'lucide-react';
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
const toLimit = (v: string) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; };

const Categorias = () => {
  const { user } = useAuth();
  const { slug: routeSlug } = useParams<{ slug?: string }>();
  const effectiveTenantSlug = routeSlug || user?.tenantSlug;
  const { categories, setCategories, products } = useStore();
  const { printers } = usePrinter();
  const navigate = useTenantNavigate();
  const sectorOptions = buildSectorOptions(printers);

  // Estados locais
  const [search, setSearch] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyCategoryForm);
  const [limitError, setLimitError] = useState('');

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ProductCategory | null>(null);

  // Busca e filtragem
  const normalize = (s?: string | null) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const q = normalize(search.trim());
  const filteredCategories = categories.filter(c => !q || normalize(c.name).includes(q));

  // Contagem de produtos por categoria
  const getProductCount = (categoryId: string) => {
    return products.filter(p => p.categoryId === categoryId).length;
  };

  // Reordenação
  const moveCategory = (indexInFiltered: number, direction: 'up' | 'down') => {
    const currentCat = filteredCategories[indexInFiltered];
    if (!currentCat) return;

    const originalIndex = categories.findIndex(c => c.id === currentCat.id);
    if (originalIndex === -1) return;

    const targetIndex = direction === 'up' ? originalIndex - 1 : originalIndex + 1;
    if (targetIndex < 0 || targetIndex >= categories.length) return;

    const nextCategories = [...categories];
    const [removed] = nextCategories.splice(originalIndex, 1);
    nextCategories.splice(targetIndex, 0, removed);

    // Atribui explicitamente orderIndex para cada categoria
    const ordered = nextCategories.map((c, i) => ({
      ...c,
      orderIndex: i,
    }));

    setCategories(ordered);
    toast.success(`Categoria "${currentCat.name}" reordenada.`);
  };

  // Criação e Edição
  const openCreate = () => {
    setEditingId(null);
    setForm({
      ...emptyCategoryForm,
      pizzaSizes: getCategoryPizzaSizes({ id: '', name: 'Pizzas', isPizzaCategory: true }, effectiveTenantSlug),
    });
    setDialogOpen(true);
  };

  const openEdit = (cat: ProductCategory) => {
    setEditingId(cat.id);
    setForm({
      name: cat.name,
      printSector: cat.printSector || 'cozinha',
      flavorRequired: !!cat.flavorRequired,
      flavorMin: cat.flavorMin != null ? String(cat.flavorMin) : '',
      flavorMax: cat.flavorMax != null ? String(cat.flavorMax) : '',
      isPizzaCategory: isPizzaOrCalzoneCategory(cat),
      pizzaSizes: [...getCategoryPizzaSizes(cat, effectiveTenantSlug)],
    });
    setLimitError('');
    setDialogOpen(true);
  };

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

    if (editingId) {
      setCategories(prev =>
        prev.map(c =>
          c.id === editingId
            ? { ...c, name: catName, printSector: form.printSector || 'cozinha', ...limits }
            : c
        )
      );
      toast.success(`Categoria "${catName}" atualizada com sucesso!`);
    } else {
      const newCategory: ProductCategory = {
        id: crypto.randomUUID(),
        name: catName,
        printSector: form.printSector || 'cozinha',
        orderIndex: categories.length,
        ...limits,
      };
      setCategories(prev => [...prev, newCategory]);
      toast.success(`Categoria "${catName}" criada com sucesso!`);
    }

    setDialogOpen(false);
    setEditingId(null);
    setForm(emptyCategoryForm);
  };

  // Exclusão
  const openDelete = (cat: ProductCategory) => {
    setDeleteTarget(cat);
    setDeleteOpen(true);
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;

    const count = getProductCount(deleteTarget.id);
    if (count > 0) {
      toast.error(`Esta categoria possui ${count} produto(s) vinculado(s) e não pode ser excluída.`);
      return;
    }

    setCategories(prev => prev.filter(c => c.id !== deleteTarget.id));
    toast.success(`Categoria "${deleteTarget.name}" excluída.`);
    setDeleteOpen(false);
    setDeleteTarget(null);
  };

  // Estatísticas
  const totalCategories = categories.length;
  const categoriesWithProducts = categories.filter(c => getProductCount(c.id) > 0).length;
  const totalProducts = products.length;

  return (
    <div className="h-full overflow-y-auto p-4 md:p-6 space-y-6">
      {/* Header section */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
              <Layers className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">Categorias do Cardápio</h1>
              <p className="text-sm text-muted-foreground">
                Defina a ordem das categorias no cardápio e vincule o setor de impressão de cada uma.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => navigate('/produtos')} className="gap-2">
            <UtensilsCrossed className="h-4 w-4" />
            Ver Produtos ({totalProducts})
          </Button>
          <Button onClick={openCreate} className="gap-2">
            <Plus className="h-4 w-4" />
            Nova Categoria
          </Button>
        </div>
      </div>

      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <p className="text-xs font-medium text-muted-foreground uppercase">Total de Categorias</p>
          <p className="text-2xl font-bold text-foreground mt-1">{totalCategories}</p>
          <p className="text-xs text-muted-foreground mt-1">Categorias ativas no sistema</p>
        </div>
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <p className="text-xs font-medium text-muted-foreground uppercase">Com Produtos Cadastrados</p>
          <p className="text-2xl font-bold text-foreground mt-1">{categoriesWithProducts}</p>
          <p className="text-xs text-muted-foreground mt-1">Categorias com pelo menos 1 item</p>
        </div>
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <p className="text-xs font-medium text-muted-foreground uppercase">Total de Produtos</p>
          <p className="text-2xl font-bold text-primary mt-1">{totalProducts}</p>
          <p className="text-xs text-muted-foreground mt-1">Itens distribuídos no cardápio</p>
        </div>
      </div>

      {/* Search and List */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="relative w-full sm:max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
            <Input
              placeholder="Buscar categoria por nome..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="pl-9 pr-9"
            />
            {search && (
              <button
                type="button"
                aria-label="Limpar busca"
                onClick={() => setSearch('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <p className="text-xs text-muted-foreground self-start sm:self-auto">
            {filteredCategories.length} {filteredCategories.length === 1 ? 'categoria listada' : 'categorias listadas'}
          </p>
        </div>

        {/* Tabela de Categorias */}
        <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead className="border-b bg-muted/60 text-xs font-semibold uppercase text-muted-foreground">
                <tr>
                  <th className="w-20 px-4 py-3 text-center">Ordem</th>
                  <th className="px-4 py-3">Categoria</th>
                  <th className="w-64 px-4 py-3">Setor de Impressão</th>
                  <th className="w-36 px-4 py-3 text-center">Produtos</th>
                  <th className="w-28 px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredCategories.map((category, index) => {
                  const productCount = getProductCount(category.id);
                  const isFirst = index === 0;
                  const isLast = index === filteredCategories.length - 1;
                  const sector = category.printSector || 'cozinha';

                  return (
                    <tr key={category.id} className="transition-colors hover:bg-muted/30">
                      {/* Reordenação */}
                      <td className="px-4 py-3 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-foreground disabled:opacity-30"
                            disabled={isFirst || search.trim().length > 0}
                            title={search ? 'Limpe a busca para reordenar' : 'Mover para cima'}
                            onClick={() => moveCategory(index, 'up')}
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-foreground disabled:opacity-30"
                            disabled={isLast || search.trim().length > 0}
                            title={search ? 'Limpe a busca para reordenar' : 'Mover para baixo'}
                            onClick={() => moveCategory(index, 'down')}
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>

                      {/* Nome */}
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEdit(category)}
                            className="font-semibold text-foreground hover:text-primary transition-colors text-left"
                          >
                            {category.name}
                          </button>
                          {isPizzaOrCalzoneCategory(category) && (
                            <Badge variant="secondary" className="text-[10px]">
                              Pizza / Calzone
                            </Badge>
                          )}
                        </div>
                      </td>

                      {/* Setor de Impressão */}
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <Printer className="h-4 w-4 shrink-0 text-muted-foreground/70" />
                          <span className="text-xs">
                            {sector === 'none' ? 'Não imprimir comanda' : sectorLabel(sector)}
                          </span>
                        </div>
                      </td>

                      {/* Produtos Vinculados */}
                      <td className="px-4 py-3 text-center">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs gap-1 font-medium hover:bg-muted"
                          onClick={() => navigate(`/produtos?categoria=${category.id}`)}
                          title="Clique para filtrar produtos desta categoria"
                        >
                          <Badge variant={productCount > 0 ? 'secondary' : 'outline'} className="text-[11px] font-semibold">
                            {productCount} {productCount === 1 ? 'item' : 'itens'}
                          </Badge>
                          <ExternalLink className="h-3 w-3 opacity-60 ml-0.5" />
                        </Button>
                      </td>

                      {/* Ações */}
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            aria-label={`Editar categoria ${category.name}`}
                            title="Editar categoria"
                            onClick={() => openEdit(category)}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive hover:text-destructive"
                            aria-label={`Excluir categoria ${category.name}`}
                            title="Excluir categoria"
                            onClick={() => openDelete(category)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {filteredCategories.length === 0 && (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-muted-foreground">
              <Layers className="h-8 w-8 opacity-40" />
              <p className="font-medium">
                {search.trim() ? `Nenhuma categoria encontrada para "${search.trim()}".` : 'Nenhuma categoria cadastrada.'}
              </p>
              {search.trim() ? (
                <Button variant="link" size="sm" onClick={() => setSearch('')}>
                  Limpar busca
                </Button>
              ) : (
                <Button size="sm" onClick={openCreate} className="mt-2">
                  <Plus className="h-4 w-4 mr-1" /> Criar primeira categoria
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Modal de Criação / Edição de Categoria */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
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
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit">
                {editingId ? 'Salvar Alterações' : 'Cadastrar Categoria'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal de Confirmação de Exclusão */}
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-5 w-5" />
              Excluir Categoria
            </DialogTitle>
          </DialogHeader>

          {deleteTarget && (
            <div className="space-y-3 pt-1">
              {getProductCount(deleteTarget.id) > 0 ? (
                <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-foreground space-y-2">
                  <p className="font-semibold text-destructive">
                    Não é possível excluir esta categoria!
                  </p>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    A categoria <strong>{deleteTarget.name}</strong> possui{' '}
                    <strong>{getProductCount(deleteTarget.id)} produto(s)</strong> vinculado(s).
                    Reatribua ou exclua os produtos antes de remover esta categoria.
                  </p>
                  <div className="pt-1">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setDeleteOpen(false);
                        navigate(`/produtos?categoria=${deleteTarget.id}`);
                      }}
                      className="text-xs gap-1"
                    >
                      <UtensilsCrossed className="h-3.5 w-3.5" />
                      Ver os produtos vinculados
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Tem certeza que deseja excluir a categoria <strong>{deleteTarget.name}</strong>? Esta ação não pode ser desfeita.
                </p>
              )}

              <DialogFooter className="gap-2 pt-2">
                <Button variant="outline" onClick={() => setDeleteOpen(false)}>
                  Cancelar
                </Button>
                {getProductCount(deleteTarget.id) === 0 && (
                  <Button variant="destructive" onClick={confirmDelete}>
                    Confirmar Exclusão
                  </Button>
                )}
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default Categorias;
