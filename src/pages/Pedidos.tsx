import React, { useState } from 'react';
import { useStore } from '@/contexts/StoreContext';
import { useAuth } from '@/contexts/AuthContext';
import { fmt } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { useOrderHistory, ORDER_HISTORY_PAGE_SIZE } from '@/hooks/use-order-history';
import { brazilToday } from '@/lib/query-pages';
import { MasterPasswordConfirmModal } from '@/components/MasterPasswordConfirmModal';
import { requiresMasterPasswordForDeletion } from '@/lib/order-permissions';
import { logAudit } from '@/lib/audit';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import type { Order } from '@/types';
import { Eye } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { OrderItemDetails } from '@/components/OrderItemDetails';

const statusColors: Record<string, string> = {
  aberto: 'bg-primary/10 text-primary border border-primary/20',
  segurado: 'bg-warning/15 text-warning-foreground border border-warning/30',
  finalizado: 'bg-success/15 text-success border border-success/30',
  cancelado: 'bg-destructive/10 text-destructive border border-destructive/20',
};

const Pedidos = () => {
  const { setOrders, freeTable } = useStore();
  const { user } = useAuth();
  const [filter, setFilter] = useState<string>('all');
  const [start, setStart] = useState(brazilToday);
  const [end, setEnd] = useState(brazilToday);
  const [page, setPage] = useState(0);
  const [pendingCancelOrder, setPendingCancelOrder] = useState<Order | null>(null);
  const [viewOrder, setViewOrder] = useState<Order | null>(null);
  const history = useOrderHistory(start, end, filter, page);
  const orders = history.data?.orders || [];

  const nonEmpty = orders.filter(o => o.total > 0 || (o.status !== 'cancelado' && o.items.length > 0));
  const filtered = filter === 'all' ? nonEmpty : nonEmpty.filter(o => o.status === filter);
  const sorted = [...filtered].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const executeCancelOrder = async (target: Order, reason?: string, authorizedByPassword = false) => {
    setOrders(prev => prev.map(o => o.id === target.id ? { ...o, status: 'cancelado' } : o));
    try {
      await supabase.from('orders').update({ status: 'cancelado' }).eq('id', target.id);
      if (target.orderType === 'mesa' && target.tableNumber) {
        await freeTable(Number(target.tableNumber), target.id);
      }
    } catch (e) {
      console.error('[Pedidos] erro ao cancelar pedido:', e);
    }
    await logAudit({
      action: 'cancel',
      entityType: 'order',
      entityId: target.id,
      details: {
        order_id: target.id,
        mesa: target.tableNumber ?? null,
        tipo_pedido: target.orderType,
        total: target.total,
        quantidade_itens: target.items.length,
        itens: target.items.map(i => ({
          nome: i.name,
          qtd: i.quantity,
          valor: i.subtotal,
          impresso: Boolean(i.printed),
        })),
        motivo: reason || 'Cancelado na tela de Pedidos',
        autorizado_por_senha_mestra: authorizedByPassword,
        executado_por: user?.name || user?.email,
      },
    });
    toast.success(`Pedido #${target.id.slice(0, 6)} cancelado com sucesso.`);
    void history.refetch();
  };

  return (
    <div className="h-full overflow-y-auto p-6">
      <h1 className="text-2xl font-bold mb-4 text-foreground">Pedidos</h1>

      <div className="flex flex-wrap gap-2 mb-4">
        <Input type="date" aria-label="Data inicial" className="w-auto" value={start} onChange={e => { setStart(e.target.value); setPage(0); }} />
        <Input type="date" aria-label="Data final" className="w-auto" value={end} onChange={e => { setEnd(e.target.value); setPage(0); }} />
        {['all', 'aberto', 'segurado', 'finalizado', 'cancelado'].map(f => (
          <Button key={f} variant={filter === f ? 'default' : 'outline'} size="sm" onClick={() => { setFilter(f); setPage(0); }}>
            {f === 'all' ? 'Todos' : f.charAt(0).toUpperCase() + f.slice(1)}
          </Button>
        ))}
      </div>
      {history.isError && <div className="mb-4 text-destructive">Não foi possível carregar o histórico. <Button variant="outline" onClick={() => void history.refetch()}>Tentar novamente</Button></div>}
      {(!start || !end || start > end) && <p className="mb-4 text-destructive">Informe um período válido.</p>}

      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Pedido</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Itens</TableHead>
              <TableHead>Total</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Data</TableHead>
              <TableHead></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {sorted.length === 0 ? (
              <TableRow><TableCell colSpan={7} className="text-center py-8 text-muted-foreground">{history.isFetching ? 'Carregando pedidos…' : 'Nenhum pedido encontrado'}</TableCell></TableRow>
            ) : sorted.map(order => (
              <TableRow key={order.id}>
                <TableCell className="font-mono text-xs">#{order.id.slice(0, 6)}</TableCell>
                <TableCell className="capitalize">{order.orderType}</TableCell>
                <TableCell>{order.items.length} itens</TableCell>
                <TableCell className="font-semibold">R$ {fmt(order.total)}</TableCell>
                <TableCell>
                  <Badge className={statusColors[order.status] || ''}>{order.status}</Badge>
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {new Date(order.createdAt).toLocaleString('pt-BR')}
                </TableCell>
                <TableCell>
                  <Button variant="ghost" size="sm" aria-label={`Visualizar pedido #${order.id.slice(0, 6)}`} onClick={() => setViewOrder(order)}>
                    <Eye className="mr-1 h-4 w-4" /> Visualizar
                  </Button>
                  {(order.status === 'aberto' || order.status === 'segurado') && (
                    <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setPendingCancelOrder(order)}>
                      Cancelar
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="flex items-center justify-end gap-3 mt-4">
        <Button variant="outline" disabled={page === 0 || history.isFetching} onClick={() => setPage(p => p - 1)}>Anterior</Button>
        <span className="text-sm text-muted-foreground">{page + 1} / {Math.max(1, Math.ceil((history.data?.count || 0) / ORDER_HISTORY_PAGE_SIZE))}</span>
        <Button variant="outline" disabled={history.isFetching || (page + 1) * ORDER_HISTORY_PAGE_SIZE >= (history.data?.count || 0)} onClick={() => setPage(p => p + 1)}>Próxima</Button>
      </div>

      <Dialog open={!!viewOrder} onOpenChange={open => { if (!open) setViewOrder(null); }}>
        <DialogContent className="flex max-h-[90vh] w-[calc(100%-2rem)] max-w-2xl flex-col">
          <DialogHeader className="shrink-0 pr-6">
            <DialogTitle>Pedido #{viewOrder?.id.slice(0, 6)}</DialogTitle>
            <DialogDescription>Consulta do pedido, sem alterar itens ou status.</DialogDescription>
          </DialogHeader>
          {viewOrder && <div className="min-h-0 flex-1 overflow-y-auto space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Badge className={statusColors[viewOrder.status] || ''}>{viewOrder.status}</Badge>
              <span className="capitalize">{viewOrder.orderType === 'balcao' ? 'Balcão' : viewOrder.orderType}{viewOrder.tableNumber ? ` · Mesa ${viewOrder.tableNumber}` : ''}</span>
              <span className="text-muted-foreground">{new Date(viewOrder.createdAt).toLocaleString('pt-BR')}</span>
            </div>
            {viewOrder.completedAt && <p className="text-sm">Finalizado em: {new Date(viewOrder.completedAt).toLocaleString('pt-BR')}</p>}
            {viewOrder.openedByName && <p className="text-sm">Atendente: {viewOrder.openedByName}</p>}
            {viewOrder.customerName && <p className="text-sm">Cliente: {viewOrder.customerName}</p>}
            <section aria-label="Itens do pedido" className="divide-y rounded-lg border">
              {viewOrder.items.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Nenhum item neste pedido.</p> : viewOrder.items.map(item => (
                <div key={item.id} className="p-3">
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 break-words font-medium">{item.name}</p>
                    <span className="shrink-0 font-semibold">R$ {fmt(item.subtotal)}</span>
                  </div>
                  <p className="text-sm text-muted-foreground">Quantidade: {fmt(item.quantity)}{item.weight != null ? ` · Peso: ${fmt(item.weight)} kg` : ''} · Valor unitário: R$ {fmt(item.price)}</p>
                  <OrderItemDetails item={item} />
                </div>
              ))}
            </section>
            {viewOrder.serviceFee > 0 && <p className="text-sm">Taxa de serviço: R$ {fmt(viewOrder.serviceFee)}</p>}
            {viewOrder.discount > 0 && <p className="text-sm">Desconto: {fmt(viewOrder.discount)}{viewOrder.discountType === 'percentage' ? '%' : ' reais'}</p>}
          </div>}
          <DialogFooter className="shrink-0 flex-row items-center justify-between gap-3 border-t pt-3 sm:justify-between">
            <p className="font-semibold">Total: R$ {fmt(viewOrder?.total || 0)}</p>
            <Button variant="outline" onClick={() => setViewOrder(null)}>Fechar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <MasterPasswordConfirmModal
        open={!!pendingCancelOrder}
        authorizationRequired={requiresMasterPasswordForDeletion(pendingCancelOrder?.items || [])}
        onClose={() => setPendingCancelOrder(null)}
        title={`Cancelar Pedido #${pendingCancelOrder?.id.slice(0, 6) || ''}`}
        description="Informe a Senha Mestra do estabelecimento para confirmar o cancelamento deste pedido. A operação será gravada nos logs de auditoria."
        summaryText={pendingCancelOrder ? `${pendingCancelOrder.orderType.toUpperCase()} · ${pendingCancelOrder.items.length} item(ns) · R$ ${fmt(pendingCancelOrder.total)}` : undefined}
        target="order"
        entityId={pendingCancelOrder?.id}
        auditContext={{
          mesa: pendingCancelOrder?.tableNumber ?? null,
          total: pendingCancelOrder?.total,
          quantidade_itens: pendingCancelOrder?.items.length,
        }}
        confirmButtonLabel="Confirmar Cancelamento"
        onAuthorized={async ({ reason, authorizedByPassword }) => {
          if (pendingCancelOrder) {
            await executeCancelOrder(pendingCancelOrder, reason, authorizedByPassword);
          }
          setPendingCancelOrder(null);
        }}
      />
    </div>
  );
};

export default Pedidos;
