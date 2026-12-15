import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { useStore } from '@/contexts/StoreContext';
import { usePeriodSales } from '@/hooks/use-period-sales';
import { readPeriodSales } from '@/lib/period-sales';
import { brazilDayBounds, brazilToday } from '@/lib/query-pages';
import { useAttendantPermissions } from '@/hooks/use-attendant-permissions';
import { CashRegister } from '@/types';
import { logAudit } from '@/lib/audit';
import { CashRegisterReceipt } from '@/components/CashRegisterReceipt';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { CurrencyInput } from '@/components/ui/currency-input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { DollarSign, Lock, Unlock, History, Plus, Minus, ArrowDownCircle, ArrowUpCircle, AlertTriangle, ShieldAlert, Filter, Search as SearchIcon, ChevronDown, Printer, Download } from 'lucide-react';
import { toast } from 'sonner';
import { Skeleton } from '@/components/ui/skeleton';
import { parseBRLInput } from '@/lib/utils';
import { canCloseCashRegister } from '@/lib/sync-outbox';
import {
  formatCashRegisterOpenDuration,
  isCashRegisterOpenOver24Hours,
} from '@/lib/cash-register-alert';

interface CashMovement {
  id: string;
  type: 'entrada' | 'saida';
  amount: number;
  description: string;
  createdAt: string;
}

function dbToCashRegister(r: any): CashRegister {
  return {
    id: r.id, openedBy: r.opened_by, openedAt: r.opened_at,
    closedAt: r.closed_at || undefined, initialAmount: Number(r.initial_amount),
    totalCash: Number(r.total_cash), totalPix: Number(r.total_pix),
    totalCard: Number(r.total_card), totalFiado: Number(r.total_fiado),
    totalSales: Number(r.total_sales), notes: r.notes || '',
  };
}

function dbToMovement(r: any): CashMovement {
  return { id: r.id, type: r.type, amount: Number(r.amount), description: r.description, createdAt: r.created_at };
}

function fmt(v: number) {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export default function Caixa() {
  const { user, isAdmin } = useAuth();
  const { orders, offlineFirstEnabled, isOnline, pendingSyncCount, isSyncingOutbox, syncNow } = useStore();
  const closeGuard = canCloseCashRegister({ offlineFirstEnabled, isOnline, pendingSyncCount });
  const { permissions } = useAttendantPermissions();
  const [currentRegister, setCurrentRegister] = useState<CashRegister | null>(null);
  const [loading, setLoading] = useState(true);
  const [initialAmount, setInitialAmount] = useState('');
  const [showReceipt, setShowReceipt] = useState(false);
  const [closedRegister, setClosedRegister] = useState<CashRegister | null>(null);
  const [history, setHistory] = useState<CashRegister[]>([]);
  const [movements, setMovements] = useState<CashMovement[]>([]);
  const [movementModal, setMovementModal] = useState<{ open: boolean; type: 'entrada' | 'saida' }>({ open: false, type: 'entrada' });
  const [movementAmount, setMovementAmount] = useState('');
  const [movementDescription, setMovementDescription] = useState('');
  const [adminConfirmModal, setAdminConfirmModal] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [adminConfirming, setAdminConfirming] = useState(false);
  // Admin auth for movement when attendant lacks manage_cash permission
  const [movementAuthModal, setMovementAuthModal] = useState<{ open: boolean; type: 'entrada' | 'saida' }>({ open: false, type: 'entrada' });
  const [movementAuthEmail, setMovementAuthEmail] = useState('');
  const [movementAuthPassword, setMovementAuthPassword] = useState('');
  const [movementAuthChecking, setMovementAuthChecking] = useState(false);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const [hasPendingItems, setHasPendingItems] = useState(false);
  const [pendingOrdersCount, setPendingOrdersCount] = useState(0);
  const [pendingTablesCount, setPendingTablesCount] = useState(0);
  
  // History filters
  const [historyUsers, setHistoryUsers] = useState<{id: string, name: string}[]>([]);
  const [filterStartDate, setFilterStartDate] = useState(() => brazilToday());
  const [filterEndDate, setFilterEndDate] = useState(() => brazilToday());
  const [filterUser, setFilterUser] = useState('all');
  const [isFiltering, setIsFiltering] = useState(false);
  const [salesError, setSalesError] = useState<string | null>(null);
  const registerSales = usePeriodSales(currentRegister?.openedAt || '', '9999-12-31T23:59:59.999Z', !!currentRegister);
  const sales = registerSales.data?.sales || [];

  useEffect(() => { fetchCurrent(); handleFilterHistory(); }, []);

  async function fetchCurrent() {
    setLoading(true);
    const { data } = await supabase
      .from('cash_registers')
      .select('*')
      .is('closed_at', null)
      .order('opened_at', { ascending: false })
      .limit(1);

    if (data && data.length > 0) {
      const reg = dbToCashRegister(data[0]);
      setCurrentRegister(reg);
      const { data: movs } = await supabase
        .from('cash_movements')
        .select('*')
        .eq('cash_register_id', data[0].id)
        .order('created_at', { ascending: false });
      setMovements((movs || []).map(dbToMovement));
    } else {
      setCurrentRegister(null);
      setMovements([]);
    }

    const { data: hist } = await supabase
      .from('cash_registers')
      .select('*')
      .not('closed_at', 'is', null)
      .order('closed_at', { ascending: false })
      .limit(10);

    setHistory((hist || []).map(dbToCashRegister));
    
    // Fetch users for filter
    const { data: profs } = await supabase.from('profiles').select('id, name');
    if (profs) setHistoryUsers(profs);
    
    setLoading(false);
  }

  async function handleFilterHistory() {
    setIsFiltering(true);
    let query = supabase
      .from('cash_registers')
      .select('*')
      .not('closed_at', 'is', null)
      .order('closed_at', { ascending: false });

    if (filterStartDate) {
      query = query.gte('opened_at', new Date(filterStartDate + 'T00:00:00').toISOString());
    }
    if (filterEndDate) {
      const end = new Date(filterEndDate + 'T00:00:00');
      end.setHours(23, 59, 59, 999);
      query = query.lte('opened_at', end.toISOString());
    }
    if (filterUser !== 'all') {
      query = query.eq('opened_by', filterUser);
    }

    const { data, error } = await query;
    if (error) {
      toast.error('Erro ao filtrar histórico');
    } else {
      setHistory((data || []).map(dbToCashRegister));
    }
    setIsFiltering(false);
  }

  async function handleOpen() {
    const amount = parseBRLInput(initialAmount);
    if (isNaN(amount) || amount < 0) {
      toast.error('Informe um valor válido para o fundo de troco');
      return;
    }

    const { data, error } = await supabase.from('cash_registers').insert({
      opened_by: user!.id,
      initial_amount: amount,
    }).select().single();

    if (error) {
      toast.error('Erro ao abrir caixa');
      return;
    }

    setCurrentRegister(dbToCashRegister(data));
    setInitialAmount('');
    setMovements([]);
    toast.success('Caixa aberto com sucesso!');
    logAudit({ userId: user!.id, userName: user!.name, action: 'open', entityType: 'cash_register', entityId: data.id, details: { fundo_troco: amount } });
  }

  async function checkPendingBeforeClose() {
    if (!closeGuard.allowed) {
      toast.error(closeGuard.reason || 'Sincronize as pendências antes de fechar o caixa.');
      return;
    }
    // Reseta o estado antes de decidir
    setHasPendingItems(false);
    setPendingOrdersCount(0);
    setPendingTablesCount(0);

    const tenantId = user?.tenantId;

    // Só considera pedidos com valor > 0 (ignora carrinhos-fantasma do PDV Balcão)
    let ordersQuery = supabase
      .from('orders')
      .select('id, order_type, status, total, table_number', { count: 'exact', head: false })
      .in('status', ['aberto', 'segurado'])
      .gt('total', 0);
    if (tenantId) ordersQuery = ordersQuery.eq('tenant_id', tenantId);
    const { data: openOrders } = await ordersQuery;

    // Mesas ocupadas — cruzadas com a existência de um pedido 'mesa' aberto
    let tablesQuery = supabase
      .from('store_tables')
      .select('id, number')
      .eq('status', 'occupied');
    if (tenantId) tablesQuery = tablesQuery.eq('tenant_id', tenantId);
    const { data: occupiedTables } = await tablesQuery;

    const openMesaNumbers = new Set(
      (openOrders || [])
        .filter((o: any) => o.order_type === 'mesa')
        .map((o: any) => Number(o.table_number))
        .filter((n: number) => !isNaN(n))
    );
    const realOccupiedTables = (occupiedTables || []).filter((t: any) =>
      openMesaNumbers.size === 0 ? true : openMesaNumbers.has(Number(t.number))
    );
    // Se há mesa 'occupied' sem pedido correspondente, é lixo residual — loga mas não bloqueia
    const ghostTables = (occupiedTables || []).length - realOccupiedTables.length;
    if (ghostTables > 0) {
      console.warn(`[caixa] ${ghostTables} mesa(s) marcadas como ocupadas sem pedido em aberto — ignorando na checagem de fechamento.`);
    }

    const ordersCount = (openOrders || []).length;
    const tablesCount = realOccupiedTables.length;
    const hasPending = ordersCount > 0 || tablesCount > 0;

    setHasPendingItems(hasPending);
    setPendingOrdersCount(ordersCount);
    setPendingTablesCount(tablesCount);

    if (hasPending) {
      if (isAdmin) {
        setCloseConfirmOpen(true);
      } else {
        setAdminConfirmModal(true);
      }
      return;
    }
    setCloseConfirmOpen(true);
  }

  async function handleAdminConfirm() {
    if (!adminPassword) {
      toast.error('Informe a senha do administrador');
      return;
    }
    setAdminConfirming(true);
    const { data: authData } = await supabase.auth.getUser();
    const { error } = await supabase.auth.signInWithPassword({
      email: authData.user?.email || user!.email,
      password: adminPassword,
    });
    setAdminConfirming(false);

    if (error) {
      toast.error('Senha incorreta');
      return;
    }
    setAdminConfirmModal(false);
    setAdminPassword('');
    logAudit({ userId: user!.id, userName: user!.name, action: 'admin_auth', entityType: 'cash_register', details: { motivo: 'Fechamento com pedidos/mesas pendentes' } });
    doClose();
  }

  async function doClose() {
    if (!currentRegister) return;
    if (!closeGuard.allowed) {
      toast.error(closeGuard.reason || 'Sincronize as pendências antes de fechar o caixa.');
      return;
    }

    const openedAt = new Date(currentRegister.openedAt);
    const now = new Date();

    let salesInPeriod;
    try {
      const confirmed = await readPeriodSales(user?.tenantId || '', openedAt.toISOString(), now.toISOString());
      salesInPeriod = confirmed.sales;
      setSalesError(null);
    } catch {
      setSalesError('Não foi possível conferir todas as vendas. O caixa não foi fechado; tente novamente.');
      return;
    }

    let totalCash = 0, totalPix = 0, totalCard = 0, totalFiado = 0;
    for (const s of salesInPeriod) {
      if (s.paymentSplits && s.paymentSplits.length > 0) {
        for (const sp of s.paymentSplits) {
          switch (sp.method) {
            case 'dinheiro': totalCash += sp.amount; break;
            case 'pix': totalPix += sp.amount; break;
            case 'cartao': totalCard += sp.amount; break;
            case 'fiado': totalFiado += sp.amount; break;
          }
        }
      } else {
        const amt = Number(s.total);
        switch (s.paymentMethod) {
          case 'dinheiro': totalCash += amt; break;
          case 'pix': totalPix += amt; break;
          case 'cartao': totalCard += amt; break;
          case 'fiado': totalFiado += amt; break;
        }
      }
    }
    const totalSales = totalCash + totalPix + totalCard + totalFiado;

    const { data, error } = await supabase.from('cash_registers').update({
      closed_at: now.toISOString(),
      total_cash: totalCash,
      total_pix: totalPix,
      total_card: totalCard,
      total_fiado: totalFiado,
      total_sales: totalSales,
    }).eq('id', currentRegister.id).select().single();

    if (error) {
      toast.error('Erro ao fechar caixa');
      return;
    }

    // Save commission records
    try {
      const { data: members } = await supabase.from('tenant_members').select('user_id, commission_percentage, role');
      const { data: profiles } = await supabase.from('profiles').select('id, name');
      if (members && profiles) {
        // Calculate per-attendant sales
        const attendantSales: Record<string, number> = {};
        for (const sale of salesInPeriod) {
          const items = (sale as any).items || [];
          for (const item of items) {
            if (item.addedBy) {
              attendantSales[item.addedBy] = (attendantSales[item.addedBy] || 0) + (item.subtotal || 0);
            }
          }
        }

        const commissionRecords = members
          .filter(m => ['atendente', 'admin'].includes(m.role))
          .map(m => {
            const p = profiles.find(pr => pr.id === m.user_id);
            const vendido = attendantSales[m.user_id] || 0;
            const pct = Number(m.commission_percentage || 0);
            return {
              cash_register_id: currentRegister.id,
              user_id: m.user_id,
              user_name: p?.name || 'Desconhecido',
              total_sales: vendido,
              commission_percentage: pct,
              commission_amount: pct > 0 ? (vendido * pct) / 100 : 0,
            };
          })
          .filter(r => r.total_sales > 0 || r.commission_amount > 0);

        if (commissionRecords.length > 0) {
          await supabase.from('commission_records').insert(commissionRecords as any);
        }
      }
    } catch (e) {
      console.error('Error saving commission records:', e);
    }

    const closed = dbToCashRegister(data);
    setClosedRegister(closed);
    setCurrentRegister(null);
    setMovements([]);
    setShowReceipt(true);
    toast.success('Caixa fechado com sucesso!');
    logAudit({ userId: user!.id, userName: user!.name, action: 'close', entityType: 'cash_register', entityId: currentRegister.id, details: { total_vendas: totalSales, dinheiro: totalCash, pix: totalPix, cartao: totalCard, fiado: totalFiado } });
    fetchCurrent();
  }

  async function handleAddMovement() {
    if (!currentRegister) return;
    const amount = parseBRLInput(movementAmount);
    if (isNaN(amount) || amount <= 0) {
      toast.error('Informe um valor válido');
      return;
    }
    if (!movementDescription.trim()) {
      toast.error('Informe a descrição/destino');
      return;
    }

    const { data, error } = await supabase.from('cash_movements').insert({
      cash_register_id: currentRegister.id,
      type: movementModal.type,
      amount,
      description: movementDescription.trim(),
    }).select().single();

    if (error) {
      toast.error('Erro ao registrar movimentação');
      return;
    }

    setMovements(prev => [dbToMovement(data), ...prev]);
    setMovementAmount('');
    setMovementDescription('');
    setMovementModal({ open: false, type: 'entrada' });
    toast.success(movementModal.type === 'entrada' ? 'Entrada registrada!' : 'Saída registrada!');
    logAudit({ userId: user!.id, userName: user!.name, action: movementModal.type, entityType: 'cash_movement', entityId: data.id, details: { valor: amount, descricao: movementDescription.trim() } });
  }

  function handleMovementClick(type: 'entrada' | 'saida') {
    if (isAdmin || permissions.manage_cash) {
      setMovementModal({ open: true, type });
    } else {
      setMovementAuthModal({ open: true, type });
    }
  }

  async function handleMovementAuth() {
    if (!movementAuthEmail.trim() || !movementAuthPassword.trim()) {
      toast.error('Informe email e senha do administrador');
      return;
    }
    setMovementAuthChecking(true);
    try {
      const { data, error } = await supabase.functions.invoke('verify-admin-password', {
        body: { email: movementAuthEmail, password: movementAuthPassword },
      });
      if (error || !data?.success) {
        toast.error(data?.error || 'Credenciais inválidas ou sem permissão');
        setMovementAuthChecking(false);
        return;
      }
      setMovementAuthChecking(false);
      const type = movementAuthModal.type;
      setMovementAuthModal({ open: false, type: 'entrada' });
      setMovementAuthEmail('');
      setMovementAuthPassword('');
      setMovementModal({ open: true, type });
    } catch {
      toast.error('Erro ao verificar credenciais');
      setMovementAuthChecking(false);
    }
  }

  // Live totals for open register
  const liveTotals = (() => {
    if (!currentRegister) return { cash: 0, pix: 0, card: 0, fiado: 0, total: 0 };
    const openedAt = new Date(currentRegister.openedAt);
    const filtered = sales.filter(s => new Date(s.date) >= openedAt);
    let cash = 0, pix = 0, card = 0, fiado = 0;
    for (const s of filtered) {
      if (s.paymentSplits && s.paymentSplits.length > 0) {
        for (const sp of s.paymentSplits) {
          switch (sp.method) {
            case 'dinheiro': cash += sp.amount; break;
            case 'pix': pix += sp.amount; break;
            case 'cartao': card += sp.amount; break;
            case 'fiado': fiado += sp.amount; break;
          }
        }
      } else {
        const amt = Number(s.total);
        switch (s.paymentMethod) {
          case 'dinheiro': cash += amt; break;
          case 'pix': pix += amt; break;
          case 'cartao': card += amt; break;
          case 'fiado': fiado += amt; break;
        }
      }
    }
    return { cash, pix, card, fiado, total: cash + pix + card + fiado };
  })();

  const totalEntradas = movements.filter(m => m.type === 'entrada').reduce((s, m) => s + m.amount, 0);
  const totalSaidas = movements.filter(m => m.type === 'saida').reduce((s, m) => s + m.amount, 0);

  if (registerSales.isError && currentRegister) return <div className="p-6 space-y-3 text-foreground">
    <p>Não foi possível conferir as vendas do caixa.</p>
    <Button variant="outline" onClick={() => void registerSales.refetch()}>Tentar novamente</Button>
  </div>;
  if (loading || (!!currentRegister && registerSales.isPending)) {
    return (
      <div className="h-full overflow-y-auto p-4 md:p-6 space-y-6 max-w-2xl mx-auto">
        <Skeleton className="h-8 w-32" />
        <Card className="p-6 space-y-4">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-10 w-full" />
          <div className="grid grid-cols-2 gap-4">
            <Skeleton className="h-20 rounded-lg" />
            <Skeleton className="h-20 rounded-lg" />
          </div>
        </Card>
        <div className="space-y-3">
          <Skeleton className="h-14 w-full rounded-lg" />
          <Skeleton className="h-14 w-full rounded-lg" />
          <Skeleton className="h-14 w-full rounded-lg" />
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-4 md:p-6 pb-24 space-y-6 max-w-2xl mx-auto">
      <h1 className="text-2xl font-bold text-foreground">Caixa</h1>

      {salesError && <Alert variant="destructive"><AlertDescription>{salesError}</AlertDescription></Alert>}
      {!currentRegister ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Unlock className="h-5 w-5" /> Abrir Caixa
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label className="text-sm font-medium text-foreground mb-1 block">Fundo de Troco (R$)</label>
              <CurrencyInput
                value={initialAmount}
                onValueChange={setInitialAmount}
              />
            </div>
            <Button onClick={handleOpen} className="w-full gap-2">
              <DollarSign className="h-4 w-4" /> Abrir Caixa
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <DollarSign className="h-5 w-5 text-primary" /> Caixa Aberto
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              Aberto em {new Date(currentRegister.openedAt).toLocaleString('pt-BR')}
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            {isCashRegisterOpenOver24Hours(currentRegister.openedAt) && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription>
                  Este caixa está aberto há mais de 24 horas ({formatCashRegisterOpenDuration(currentRegister.openedAt)}). Recomenda-se realizar o fechamento abaixo.
                </AlertDescription>
              </Alert>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg bg-muted p-3">
                <p className="text-xs text-muted-foreground">Fundo de Troco</p>
                <p className="text-lg font-bold text-foreground">{fmt(currentRegister.initialAmount)}</p>
              </div>
              <div className="rounded-lg bg-muted p-3">
                <p className="text-xs text-muted-foreground">Total Vendas</p>
                <p className="text-lg font-bold text-foreground">{fmt(liveTotals.total)}</p>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium text-foreground">Vendas por forma de pagamento:</p>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="flex justify-between bg-muted/50 rounded px-3 py-2">
                  <span className="text-muted-foreground">Dinheiro</span>
                  <span className="font-medium text-foreground">{fmt(liveTotals.cash)}</span>
                </div>
                <div className="flex justify-between bg-muted/50 rounded px-3 py-2">
                  <span className="text-muted-foreground">PIX</span>
                  <span className="font-medium text-foreground">{fmt(liveTotals.pix)}</span>
                </div>
                <div className="flex justify-between bg-muted/50 rounded px-3 py-2">
                  <span className="text-muted-foreground">Cartão</span>
                  <span className="font-medium text-foreground">{fmt(liveTotals.card)}</span>
                </div>
                <div className="flex justify-between bg-muted/50 rounded px-3 py-2">
                  <span className="text-muted-foreground">Fiado</span>
                  <span className="font-medium text-foreground">{fmt(liveTotals.fiado)}</span>
                </div>
              </div>
            </div>

            {/* Cash movements summary */}
            {(totalEntradas > 0 || totalSaidas > 0) && (
              <div className="space-y-2">
                <p className="text-sm font-medium text-foreground">Movimentações:</p>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div className="flex justify-between bg-success/10 rounded px-3 py-2">
                    <span className="text-success dark:text-success">Entradas</span>
                    <span className="font-medium text-success dark:text-success">{fmt(totalEntradas)}</span>
                  </div>
                  <div className="flex justify-between bg-destructive/10 rounded px-3 py-2">
                    <span className="text-destructive dark:text-destructive">Saídas</span>
                    <span className="font-medium text-destructive dark:text-destructive">{fmt(totalSaidas)}</span>
                  </div>
                </div>
              </div>
            )}

            <div className="rounded-lg bg-primary/10 p-3">
              <p className="text-xs text-muted-foreground">Saldo em Caixa (Fundo + Dinheiro + Entradas - Saídas)</p>
              <p className="text-xl font-bold text-primary">{fmt(currentRegister.initialAmount + liveTotals.cash + totalEntradas - totalSaidas)}</p>
            </div>

            {/* Movement buttons */}
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                className="gap-2"
                onClick={() => handleMovementClick('entrada')}
              >
                <ArrowDownCircle className="h-4 w-4 text-success" /> Entrada
              </Button>
              <Button
                variant="outline"
                className="gap-2"
                onClick={() => handleMovementClick('saida')}
              >
                <ArrowUpCircle className="h-4 w-4 text-destructive" /> Saída / Sangria
              </Button>
            </div>

            {/* Movement history */}
            {movements.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium text-foreground">Histórico de movimentações:</p>
                <div className="space-y-1 max-h-40 overflow-auto">
                  {movements.map(m => (
                    <div key={m.id} className="flex items-center justify-between text-sm bg-muted/50 rounded px-3 py-2">
                      <div className="flex items-center gap-2">
                        {m.type === 'entrada' ? (
                          <Plus className="h-3.5 w-3.5 text-success" />
                        ) : (
                          <Minus className="h-3.5 w-3.5 text-destructive" />
                        )}
                        <span className="text-foreground">{m.description}</span>
                      </div>
                      <span className={`font-medium ${m.type === 'entrada' ? 'text-success' : 'text-destructive'}`}>
                        {m.type === 'entrada' ? '+' : '-'}{fmt(m.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {offlineFirstEnabled && !closeGuard.allowed && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                  <span>{closeGuard.reason}</span>
                  {isOnline && pendingSyncCount > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isSyncingOutbox}
                      onClick={() => void syncNow().catch(() => undefined)}
                    >
                      {isSyncingOutbox ? 'Sincronizando...' : 'Sincronizar agora'}
                    </Button>
                  )}
                </AlertDescription>
              </Alert>
            )}

            <Button onClick={checkPendingBeforeClose} variant="destructive" disabled={!closeGuard.allowed} className="w-full gap-2">
              <Lock className="h-4 w-4" /> Fechar Caixa
            </Button>
          </CardContent>
        </Card>
        </>
      )}

      {/* Service fee & commission section — accessible when caixa is open OR anytime for admin even when closed */}
      {(currentRegister || isAdmin) && (
        <Accordion type="single" collapsible className="w-full">
          <AccordionItem value="commissions" className="border rounded-xl bg-card overflow-hidden">
            <AccordionTrigger className="px-6 py-4 hover:no-underline [&[data-state=open]>svg]:rotate-180">
              <div className="flex items-center justify-between w-full pr-2">
                <div className="flex items-center gap-2 text-lg font-semibold">
                  <DollarSign className="h-5 w-5 text-primary" /> Taxa de Serviço & Vendas por Atendente
                </div>
                {!currentRegister && (
                  <span className="text-xs bg-amber-500/10 text-amber-600 dark:text-amber-400 font-normal px-2.5 py-0.5 rounded-full border border-amber-500/20">
                    Caixa fechado (Acesso Admin)
                  </span>
                )}
              </div>
            </AccordionTrigger>
            <AccordionContent className="px-6 pb-6 pt-2">
              <ServiceFeeCommissionCard orders={orders} />
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      )}

      <Accordion type="single" collapsible className="w-full">
          <AccordionItem value="history" className="border rounded-xl bg-card overflow-hidden">
            <AccordionTrigger className="px-6 py-4 hover:no-underline [&[data-state=open]>svg]:rotate-180">
              <div className="flex items-center gap-2 text-lg font-semibold">
                <History className="h-5 w-5 text-primary" /> Histórico de Caixa
              </div>
            </AccordionTrigger>
            <AccordionContent className="px-6 pb-6 pt-2">
              <div className="space-y-4">
                {/* Quick date shortcuts */}
                <div className="flex flex-wrap gap-1.5">
                  {([['today','Hoje'],['yesterday','Ontem'],['lastweek','Sem. passada'],['lastmonth','Mês passado']] as const).map(([p, l]) => {
                    function applyHistoryQuick(preset: string) {
                      const now = new Date();
                      if (preset === 'today') { const d = now.toLocaleDateString('en-CA'); setFilterStartDate(d); setFilterEndDate(d); }
                      else if (preset === 'yesterday') { const y = new Date(now); y.setDate(y.getDate()-1); const d = y.toLocaleDateString('en-CA'); setFilterStartDate(d); setFilterEndDate(d); }
                      else if (preset === 'lastweek') { const dow = now.getDay(); const mon = new Date(now); mon.setDate(now.getDate()-((dow+6)%7)-7); const sun = new Date(mon); sun.setDate(mon.getDate()+6); setFilterStartDate(mon.toLocaleDateString('en-CA')); setFilterEndDate(sun.toLocaleDateString('en-CA')); }
                      else { const first = new Date(now.getFullYear(), now.getMonth()-1, 1); const last = new Date(now.getFullYear(), now.getMonth(), 0); setFilterStartDate(first.toLocaleDateString('en-CA')); setFilterEndDate(last.toLocaleDateString('en-CA')); }
                    }
                    return (
                      <button key={p} onClick={() => applyHistoryQuick(p)}
                        className="text-[11px] px-2.5 py-1 rounded-full border border-muted bg-muted/30 hover:bg-primary hover:text-primary-foreground hover:border-primary transition-colors font-medium">
                        {l}
                      </button>
                    );
                  })}
                </div>

                {/* Filter inputs — responsive */}
                <div className="bg-muted/30 p-3 rounded-lg border border-muted space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label className="text-[10px] uppercase text-muted-foreground">Início</Label>
                      <Input type="date" value={filterStartDate} onChange={e => setFilterStartDate(e.target.value)} className="h-8 text-xs" />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[10px] uppercase text-muted-foreground">Fim</Label>
                      <Input type="date" value={filterEndDate} onChange={e => setFilterEndDate(e.target.value)} className="h-8 text-xs" />
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <div className="space-y-1 flex-1 min-w-0">
                      <Label className="text-[10px] uppercase text-muted-foreground">Usuário</Label>
                      <Select value={filterUser} onValueChange={setFilterUser}>
                        <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Todos" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Todos</SelectItem>
                          {historyUsers.map(u => (
                            <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-end">
                      <Button onClick={handleFilterHistory} className="h-8 gap-1.5 px-3 shrink-0" disabled={isFiltering}>
                        {isFiltering ? <div className="h-3 w-3 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <SearchIcon className="h-3.5 w-3.5" />}
                        Filtrar
                      </Button>
                    </div>
                  </div>
                </div>


                <div className="space-y-2">
                  {history.map(h => (
                    <button
                      key={h.id}
                      onClick={() => { setClosedRegister(h); setShowReceipt(true); }}
                      className="w-full flex justify-between items-center rounded-lg bg-muted/50 hover:bg-muted px-4 py-3 text-sm transition-colors border border-transparent hover:border-primary/20"
                    >
                      <div className="text-left">
                        <p className="font-medium text-foreground">
                          {new Date(h.openedAt).toLocaleDateString('pt-BR')}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {new Date(h.openedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                          {' → '}
                          {h.closedAt && new Date(h.closedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                        </p>
                      </div>
                      <span className="font-bold text-foreground">{fmt(h.totalSales)}</span>
                    </button>
                  ))}
                  {history.length === 0 && (
                    <p className="text-center py-6 text-sm text-muted-foreground">Nenhum caixa encontrado com estes filtros.</p>
                  )}
                </div>
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>

      {closedRegister && (
        <CashRegisterReceipt
          register={closedRegister}
          operatorName={user?.name || 'Operador'}
          open={showReceipt}
          onClose={() => setShowReceipt(false)}
        />
      )}

      {/* Movement Modal */}
      <Dialog open={movementModal.open} onOpenChange={() => setMovementModal({ open: false, type: 'entrada' })}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {movementModal.type === 'entrada' ? '📥 Registrar Entrada' : '📤 Registrar Saída / Sangria'}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {movementModal.type === 'saida' && currentRegister && (() => {
              const cashBalance = currentRegister.initialAmount + liveTotals.cash + totalEntradas - totalSaidas;
              const parsedAmount = parseBRLInput(movementAmount);
              const exceedsBalance = !isNaN(parsedAmount) && parsedAmount > 0 && parsedAmount > cashBalance;
              return (
                <>
                  <div className="rounded-lg bg-primary/10 p-3">
                    <p className="text-xs text-muted-foreground">Saldo em Dinheiro no Caixa</p>
                    <p className="text-lg font-bold text-primary">{fmt(cashBalance)}</p>
                  </div>
                  {exceedsBalance && (
                    <div className="flex items-start gap-2 rounded-lg border border-destructive/50 bg-destructive/10 p-3">
                      <AlertTriangle className="h-4 w-4 text-destructive mt-0.5 shrink-0" />
                      <p className="text-sm text-destructive">
                        O valor informado ({fmt(parsedAmount)}) é maior que o saldo atual em caixa ({fmt(cashBalance)}).
                      </p>
                    </div>
                  )}
                </>
              );
            })()}
            <div>
              <Label>Valor (R$)</Label>
              <CurrencyInput
                value={movementAmount}
                onValueChange={setMovementAmount}
              />
            </div>
            <div>
              <Label>Descrição / Destino *</Label>
              <Input
                placeholder={movementModal.type === 'entrada' ? 'Ex: Fundo de troco adicional' : 'Ex: Pagamento fornecedor, Sangria'}
                value={movementDescription}
                onChange={e => setMovementDescription(e.target.value)}
              />
            </div>
          </div>
          <div className="flex gap-2 pt-2">
            <Button variant="outline" className="flex-1" onClick={() => setMovementModal({ open: false, type: 'entrada' })}>
              Cancelar
            </Button>
            <Button
              className="flex-1"
              onClick={handleAddMovement}
              disabled={movementModal.type === 'saida' && (() => {
                const parsedAmount = parseBRLInput(movementAmount);
                const cashBalance = currentRegister ? currentRegister.initialAmount + liveTotals.cash + totalEntradas - totalSaidas : 0;
                return !isNaN(parsedAmount) && parsedAmount > cashBalance;
              })()}
            >
              Registrar
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Admin confirmation modal */}
      <Dialog open={adminConfirmModal} onOpenChange={setAdminConfirmModal}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" /> Confirmação necessária
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Existem pedidos não finalizados ou mesas abertas. Para fechar o caixa mesmo assim, confirme com a senha do administrador.
            </p>
            <div>
              <Label>Senha do administrador</Label>
              <PasswordInput
                placeholder="••••••"
                value={adminPassword}
                onChange={e => setAdminPassword(e.target.value)}
              />
            </div>
          </div>
          <div className="flex gap-2 pt-2">
            <Button variant="outline" className="flex-1" onClick={() => { setAdminConfirmModal(false); setAdminPassword(''); }}>
              Cancelar
            </Button>
            <Button variant="destructive" className="flex-1" onClick={handleAdminConfirm} disabled={adminConfirming}>
              {adminConfirming ? 'Verificando...' : 'Confirmar e Fechar'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Movement authorization modal (for attendants without manage_cash) */}
      <Dialog open={movementAuthModal.open} onOpenChange={() => { setMovementAuthModal({ open: false, type: 'entrada' }); setMovementAuthEmail(''); setMovementAuthPassword(''); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-warning-foreground" /> Autorização necessária
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Alert className="border-warning/40/50 bg-warning/10">
              <AlertTriangle className="h-4 w-4 text-warning-foreground" />
              <AlertDescription className="text-sm">
                Você não tem permissão para realizar movimentações no caixa. Solicite a autorização de um administrador.
              </AlertDescription>
            </Alert>
            <div>
              <Label>Email do administrador</Label>
              <Input
                type="email"
                placeholder="admin@email.com"
                value={movementAuthEmail}
                onChange={e => setMovementAuthEmail(e.target.value)}
              />
            </div>
            <div>
              <Label>Senha do administrador</Label>
              <PasswordInput
                placeholder="••••••"
                value={movementAuthPassword}
                onChange={e => setMovementAuthPassword(e.target.value)}
              />
            </div>
          </div>
          <div className="flex gap-2 pt-2">
            <Button variant="outline" className="flex-1" onClick={() => { setMovementAuthModal({ open: false, type: 'entrada' }); setMovementAuthEmail(''); setMovementAuthPassword(''); }}>
              Cancelar
            </Button>
            <Button className="flex-1" onClick={handleMovementAuth} disabled={movementAuthChecking}>
              {movementAuthChecking ? 'Verificando...' : 'Autorizar'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Close confirmation */}
      <AlertDialog open={closeConfirmOpen} onOpenChange={setCloseConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Fechar Caixa?</AlertDialogTitle>
            <AlertDialogDescription>
              {isAdmin && hasPendingItems ? (
                <span className="text-destructive font-medium block mb-2">
                  AVISO: {pendingOrdersCount > 0 && `${pendingOrdersCount} pedido${pendingOrdersCount > 1 ? 's' : ''} em aberto`}
                  {pendingOrdersCount > 0 && pendingTablesCount > 0 && ' e '}
                  {pendingTablesCount > 0 && `${pendingTablesCount} mesa${pendingTablesCount > 1 ? 's' : ''} ocupada${pendingTablesCount > 1 ? 's' : ''}`}.
                </span>
              ) : null}
              Tem certeza que deseja fechar o caixa? Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setCloseConfirmOpen(false); doClose(); }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Confirmar Fechamento
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function ServiceFeeCommissionCard({ orders }: { orders: any[] }) {
  const { user } = useAuth();
  const { settings, printSettings } = useStore();
  const [attendants, setAttendants] = useState<{ id: string; name: string; commission: number }[]>([]);
  const [appliedDates, setAppliedDates] = useState(() => ({ start: brazilToday(), end: brazilToday() }));
  const feeQuery = usePeriodSales(brazilDayBounds(appliedDates.start).from, brazilDayBounds(appliedDates.end).to);
  const filteredSales = feeQuery.data?.sales || [];
  const [startDate, setStartDate] = useState(() => brazilToday());
  const [endDate, setEndDate] = useState(() => brazilToday());
  const orderFees = Object.fromEntries((feeQuery.data?.orders || []).map(o => [o.id, { type: o.orderType, fee: o.serviceFee, openedBy: o.openedBy }]));
  const [selectedAttendant, setSelectedAttendant] = useState('all');
  const [isSearching, setIsSearching] = useState(false);
  const [filterLabel, setFilterLabel] = useState('');

  function applyQuickDate(preset: 'today' | 'yesterday' | 'lastweek' | 'lastmonth', label: string) {
    const now = new Date();
    let s = '', e = '';
    if (preset === 'today') {
      s = e = now.toLocaleDateString('en-CA');
    } else if (preset === 'yesterday') {
      const y = new Date(now); y.setDate(y.getDate() - 1);
      s = e = y.toLocaleDateString('en-CA');
    } else if (preset === 'lastweek') {
      const dow = now.getDay();
      const mon = new Date(now); mon.setDate(now.getDate() - ((dow + 6) % 7) - 7);
      const sun = new Date(mon); sun.setDate(mon.getDate() + 6);
      s = mon.toLocaleDateString('en-CA'); e = sun.toLocaleDateString('en-CA');
    } else {
      const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const last = new Date(now.getFullYear(), now.getMonth(), 0);
      s = first.toLocaleDateString('en-CA'); e = last.toLocaleDateString('en-CA');
    }
    setStartDate(s); setEndDate(e); setFilterLabel(label);
  }

  useEffect(() => {
    async function fetchAttendants() {
      const { data: members } = await supabase.from('tenant_members').select('user_id, commission_percentage, role');
      const { data: profiles } = await supabase.from('profiles').select('id, name');
      if (!members) return;
      const atts = members
        .filter(m => (m as any).role === 'atendente' || (m as any).role === 'admin')
        .map(m => {
          const p = profiles?.find(pr => pr.id === m.user_id);
          return { id: m.user_id, name: p?.name || `Atendente (${m.user_id.slice(0,6)})`, commission: Number((m as any).commission_percentage || 0) };
        });
      setAttendants(atts);
    }
    fetchAttendants();
  }, []);

  async function handleSearch() {
    if (!startDate || !endDate || startDate > endDate) return;
    setAppliedDates({ start: startDate, end: endDate });
    if (startDate === appliedDates.start && endDate === appliedDates.end) {
      setIsSearching(true);
      try { await feeQuery.refetch(); } finally { setIsSearching(false); }
    }
  }

  // Calculate service fee total from mesa orders in filtered period
  const orderInfo = (s: any) => {
    const id = s.order_id || s.orderId;
    const db = orderFees[id];
    if (db) return { type: db.type, fee: db.fee };
    const o = orders.find((x: any) => x.id === id);
    return o ? { type: o.orderType, fee: Number(o.serviceFee || 0) } : null;
  };
  const mesaSalesInPeriod = filteredSales.filter(s => orderInfo(s)?.type === 'mesa');

  const totalServiceFee = mesaSalesInPeriod.reduce((sum: number, s: any) => {
    return sum + (orderInfo(s)?.fee || 0);
  }, 0);

  // Calculate per-attendant sales, item counts, and order counts
  const attendantSales: Record<string, number> = {};
  const attendantItemsCount: Record<string, number> = {};
  const attendantOrdersCount: Record<string, Set<string>> = {};

  for (const sale of filteredSales) {
    const saleId = sale.orderId;
    const sOrder = feeQuery.data?.orders.find(o => o.id === saleId) || orders.find((x: any) => x.id === saleId);
    const items = sale.items || [];
    for (const item of items) {
      const attId = item.addedBy || sOrder?.openedBy;
      if (attId) {
        attendantSales[attId] = (attendantSales[attId] || 0) + Number(item.subtotal || (item.price * item.quantity) || 0);
        attendantItemsCount[attId] = (attendantItemsCount[attId] || 0) + Number(item.quantity || 1);
        if (!attendantOrdersCount[attId]) attendantOrdersCount[attId] = new Set();
        if (saleId) attendantOrdersCount[attId].add(saleId);
      }
    }
  }

  const displayedAttendants = selectedAttendant === 'all' ? attendants : attendants.filter(a => a.id === selectedAttendant);
  const periodLabel = filterLabel || (startDate || endDate ? `${startDate} → ${endDate}` : '');

  // A4 Printing and PDF Export
  const handlePrintA4 = (mode: 'print' | 'pdf' = 'print') => {
    const win = window.open('', '_blank', 'width=900,height=1100');
    if (!win) {
      toast.error('Permita popups para imprimir ou gerar PDF.');
      return;
    }
    const storeName = printSettings?.storeName || 'IZYFOOD';
    const storeDoc = printSettings?.document ? `${printSettings.documentType?.toUpperCase() || 'DOC'}: ${printSettings.document}` : '';
    const storePhone = printSettings?.whatsapp ? `Tel: ${printSettings.whatsapp}` : '';
    const periodText = periodLabel || `${startDate} a ${endDate}`;

    let totalGeralVendido = 0;
    let totalGeralComissao = 0;
    let totalGeralPedidos = 0;
    let totalGeralItens = 0;

    const rows = displayedAttendants.map((att, idx) => {
      const vendido = attendantSales[att.id] || 0;
      const comissao = att.commission > 0 ? (vendido * att.commission) / 100 : 0;
      const pedidos = attendantOrdersCount[att.id]?.size || 0;
      const itens = attendantItemsCount[att.id] || 0;
      totalGeralVendido += vendido;
      totalGeralComissao += comissao;
      totalGeralPedidos += pedidos;
      totalGeralItens += itens;

      return `
        <tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td><strong>${att.name}</strong></td>
          <td style="text-align:center;">${pedidos}</td>
          <td style="text-align:center;">${itens}</td>
          <td style="text-align:right;">R$ ${fmt(vendido)}</td>
          <td style="text-align:center;">${att.commission}%</td>
          <td style="text-align:right;font-weight:bold;color:#166534;">R$ ${fmt(comissao)}</td>
        </tr>
      `;
    }).join('');

    const docTitle = mode === 'pdf'
      ? `Relatorio_Vendas_Atendentes_${startDate}_a_${endDate}`
      : 'Relatório de Vendas por Atendente';

    win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8"/>
  <title>${docTitle}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm 14mm 14mm 14mm; }
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #0f172a; margin: 0; padding: 0; font-size: 11px; background: #fff; }
    .header { border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: flex-start; }
    .store-info h1 { font-size: 18px; margin: 0 0 2px 0; color: #0f172a; font-weight: 800; }
    .store-info p { margin: 0; font-size: 10.5px; color: #64748b; }
    .report-badge { text-align: right; }
    .report-badge .badge-title { font-size: 13px; font-weight: 700; color: #0f172a; text-transform: uppercase; }
    .meta-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px 12px; margin-bottom: 12px; font-size: 10.5px; }
    .meta-item .label { color: #64748b; font-size: 9px; text-transform: uppercase; font-weight: 600; margin-bottom: 1px; }
    .meta-item .value { font-weight: 600; color: #0f172a; }
    .kpi-cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px; }
    .kpi-card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; background: #ffffff; }
    .kpi-title { font-size: 9px; font-weight: 600; text-transform: uppercase; color: #64748b; margin-bottom: 2px; }
    .kpi-value { font-size: 14px; font-weight: 800; color: #0f172a; }
    .kpi-value.green { color: #166534; }
    table.data-table { width: 100%; border-collapse: collapse; font-size: 10.5px; margin-bottom: 20px; }
    table.data-table th, table.data-table td { border: 1px solid #cbd5e1; padding: 6px 8px; }
    table.data-table thead th { background: #f1f5f9; font-weight: 700; text-transform: uppercase; font-size: 9.5px; color: #334155; }
    table.data-table tbody tr:nth-child(even) { background: #fafafa; }
    table.data-table tfoot td { background: #f1f5f9; font-weight: 700; border-top: 2px solid #0f172a; }
    .signatures { margin-top: 32px; display: flex; justify-content: space-around; page-break-inside: avoid; }
    .sign-box { width: 220px; text-align: center; font-size: 10px; }
    .sign-line { border-top: 1px solid #475569; margin-bottom: 4px; }
    .footer-note { margin-top: 16px; font-size: 9px; color: #94a3b8; text-align: center; }
    .no-print-bar { background: #0f172a; color: #fff; padding: 8px 14px; margin: -12mm -14mm 12px -14mm; display: flex; justify-content: space-between; align-items: center; font-size: 11.5px; }
    .no-print-bar button { background: #2563eb; color: #fff; border: none; padding: 5px 12px; border-radius: 4px; cursor: pointer; font-weight: 600; }
    @media print { .no-print-bar { display: none !important; } body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
  </style>
</head>
<body>
  <div class="no-print-bar">
    <span>${mode === 'pdf' ? '📄 Salvar como PDF: na caixa de diálogo, selecione "Salvar como PDF" como Destino.' : '🖨️ Pré-visualização de Impressão A4'}</span>
    <button onclick="window.print()">${mode === 'pdf' ? 'Salvar em PDF' : 'Imprimir Agora'}</button>
  </div>
  <div class="header">
    <div class="store-info">
      <h1>${storeName}</h1>
      <p>${[storeDoc, storePhone].filter(Boolean).join(' • ')}</p>
    </div>
    <div class="report-badge">
      <div class="badge-title">Vendas por Atendente</div>
      <div style="font-size: 10px; color: #64748b; margin-top: 2px;">Módulo Caixa</div>
    </div>
  </div>
  <div class="meta-grid">
    <div class="meta-item"><div class="label">Período</div><div class="value">${periodText}</div></div>
    <div class="meta-item"><div class="label">Atendente</div><div class="value">${selectedAttendant === 'all' ? 'Todos os Atendentes' : (attendants.find(a => a.id === selectedAttendant)?.name || selectedAttendant)}</div></div>
    <div class="meta-item"><div class="label">Data de Emissão</div><div class="value">${new Date().toLocaleString('pt-BR')}</div></div>
    <div class="meta-item"><div class="label">Emitido Por</div><div class="value">${user?.name || 'Administrador'}</div></div>
  </div>
  <div class="kpi-cards">
    <div class="kpi-card"><div class="kpi-title">Total Vendido</div><div class="kpi-value">R$ ${fmt(totalGeralVendido)}</div></div>
    <div class="kpi-card"><div class="kpi-title">Total Comissões</div><div class="kpi-value green">R$ ${fmt(totalGeralComissao)}</div></div>
    <div class="kpi-card"><div class="kpi-title">Qtd. Itens Vendidos</div><div class="kpi-value">${totalGeralItens}</div></div>
    <div class="kpi-card"><div class="kpi-title">Taxa Serviço (Mesa)</div><div class="kpi-value">R$ ${fmt(totalServiceFee)}</div></div>
  </div>
  <table class="data-table">
    <thead>
      <tr>
        <th style="width:28px;text-align:center;">#</th>
        <th>Atendente / Usuário</th>
        <th style="width:65px;text-align:center;">Pedidos</th>
        <th style="width:65px;text-align:center;">Itens</th>
        <th style="width:95px;text-align:right;">Total Vendido</th>
        <th style="width:50px;text-align:center;">% Com.</th>
        <th style="width:95px;text-align:right;">Comissão</th>
      </tr>
    </thead>
    <tbody>
      ${rows || '<tr><td colspan="7" style="text-align:center;padding:16px;color:#64748b;">Nenhuma venda neste período.</td></tr>'}
    </tbody>
    <tfoot>
      <tr>
        <td colspan="2" style="text-align:right;">TOTAIS:</td>
        <td style="text-align:center;">${totalGeralPedidos}</td>
        <td style="text-align:center;">${totalGeralItens}</td>
        <td style="text-align:right;">R$ ${fmt(totalGeralVendido)}</td>
        <td style="text-align:center;">—</td>
        <td style="text-align:right;color:#166534;">R$ ${fmt(totalGeralComissao)}</td>
      </tr>
    </tfoot>
  </table>
  <div class="signatures">
    <div class="sign-box"><div class="sign-line"></div><div>Administração / Responsável</div></div>
    <div class="sign-box"><div class="sign-line"></div><div>Conferência / Atendente</div></div>
  </div>
  <div class="footer-note">Documento gerado em ${new Date().toLocaleString('pt-BR')}</div>
</body>
</html>`);
    win.document.close();
    win.focus();
    setTimeout(() => { win.print(); }, 400);
  };

  if (feeQuery.isPending || feeQuery.isError) return <div className="space-y-3 text-foreground">
    <p>{feeQuery.isError ? 'Não foi possível conferir as vendas e taxas do período.' : 'Carregando vendas e taxas…'}</p>
    {feeQuery.isError && <Button variant="outline" onClick={() => void feeQuery.refetch()}>Tentar novamente</Button>}
  </div>;

  return (
    <div className="space-y-4">
      {/* Quick date shortcuts */}
      <div className="flex flex-wrap gap-1.5">
        {([['today','Hoje'],['yesterday','Ontem'],['lastweek','Sem. passada'],['lastmonth','Mês passado']] as const).map(([p, l]) => (
          <button key={p} onClick={() => applyQuickDate(p, l)}
            className="text-[11px] px-2.5 py-1 rounded-full border border-muted bg-muted/30 hover:bg-primary hover:text-primary-foreground hover:border-primary transition-colors font-medium">
            {l}
          </button>
        ))}
      </div>

      {/* Filters & Actions */}
      <div className="bg-muted/30 p-3 rounded-lg border border-muted space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label className="text-[10px] uppercase text-muted-foreground">Início</Label>
            <Input type="date" value={startDate} onChange={e => { setStartDate(e.target.value); setFilterLabel(''); }} className="h-8 text-xs" />
          </div>
          <div className="space-y-1">
            <Label className="text-[10px] uppercase text-muted-foreground">Fim</Label>
            <Input type="date" value={endDate} onChange={e => { setEndDate(e.target.value); setFilterLabel(''); }} className="h-8 text-xs" />
          </div>
        </div>
        <div className="flex flex-wrap sm:flex-nowrap gap-2 items-end">
          <div className="space-y-1 flex-1 min-w-[140px]">
            <Label className="text-[10px] uppercase text-muted-foreground">Atendente</Label>
            <Select value={selectedAttendant} onValueChange={setSelectedAttendant}>
              <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Todos" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os Atendentes</SelectItem>
                {attendants.map(u => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="flex gap-1.5 shrink-0">
            <Button onClick={handleSearch} className="h-8 gap-1.5 px-3" disabled={isSearching}>
              {isSearching ? <div className="h-3 w-3 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <SearchIcon className="h-3.5 w-3.5" />}
              Filtrar
            </Button>
            <Button onClick={() => handlePrintA4('print')} variant="outline" className="h-8 gap-1.5 px-2.5 text-xs" title="Imprimir Relatório A4">
              <Printer className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Imprimir</span> A4
            </Button>
            <Button onClick={() => handlePrintA4('pdf')} variant="outline" className="h-8 gap-1.5 px-2.5 text-xs" title="Salvar Relatório em PDF">
              <Download className="h-3.5 w-3.5" />
              PDF
            </Button>
          </div>
        </div>
      </div>

      <div className="rounded-lg bg-warning/10 p-3">
        <p className="text-xs text-muted-foreground">
          Total Taxa de Serviço (Mesa)
          {periodLabel && <span className="ml-1 text-primary font-medium">· {periodLabel}</span>}
        </p>
        <p className="text-xl font-bold text-warning-foreground dark:text-warning-foreground">{fmt(totalServiceFee)}</p>
      </div>

      {displayedAttendants.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <p className="text-sm font-medium text-foreground">
              Vendas e comissões por atendente:
              {periodLabel && <span className="ml-2 text-xs text-primary font-normal">· {periodLabel}</span>}
            </p>
          </div>
          <div className="border rounded-lg overflow-hidden bg-card">
            <Table>
              <TableHeader className="bg-muted/50">
                <TableRow>
                  <TableHead className="h-9 text-[11px] uppercase">Atendente</TableHead>
                  <TableHead className="h-9 text-[11px] uppercase text-center">Pedidos</TableHead>
                  <TableHead className="h-9 text-[11px] uppercase text-center">Itens</TableHead>
                  <TableHead className="h-9 text-[11px] uppercase text-center">% Com.</TableHead>
                  <TableHead className="h-9 text-[11px] uppercase text-right">Vendido</TableHead>
                  <TableHead className="h-9 text-[11px] uppercase text-right">Comissão</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {displayedAttendants.map(att => {
                  const vendido = attendantSales[att.id] || 0;
                  const comissao = att.commission > 0 ? (vendido * att.commission) / 100 : 0;
                  const pedidos = attendantOrdersCount[att.id]?.size || 0;
                  const itens = attendantItemsCount[att.id] || 0;
                  if (vendido === 0 && comissao === 0) return null;
                  return (
                    <TableRow key={att.id} className="h-10">
                      <TableCell className="py-2 text-xs font-medium">{att.name}</TableCell>
                      <TableCell className="py-2 text-xs text-center text-muted-foreground">{pedidos}</TableCell>
                      <TableCell className="py-2 text-xs text-center text-muted-foreground">{itens}</TableCell>
                      <TableCell className="py-2 text-xs text-center text-muted-foreground">{att.commission}%</TableCell>
                      <TableCell className="py-2 text-xs text-right font-medium">{fmt(vendido)}</TableCell>
                      <TableCell className="py-2 text-xs text-right font-bold text-primary">{fmt(comissao)}</TableCell>
                    </TableRow>
                  );
                })}
                {(filteredSales.length === 0 || !displayedAttendants.some(att => (attendantSales[att.id] || 0) > 0)) && (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-4 text-xs text-muted-foreground italic">
                      {filteredSales.length === 0 ? 'Aplique um filtro para ver os dados.' : 'Nenhuma venda neste período.'}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </div>
  );
}
