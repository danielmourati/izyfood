import { mergePrintedFlags } from '@/lib/printed-guard';
import { OrderOutbox, reconcilePendingOrders, overlayPendingOrder } from '@/lib/order-outbox';
import { isOfflineFirstEnabled, usesDurableOrderOutbox } from '@/lib/offline-feature';
import {
  SyncOutbox,
  OFFLINE_ITEMS_PRESERVED_MESSAGE,
  computeBackoffDelayMs,
  isNetworkLikeError,
  isPermanentConflictError,
  selectOfflineItemsToPrint,
} from '@/lib/sync-outbox';
import { insertPrintJob } from '@/lib/print-queue';
import { getDeviceLabel } from '@/lib/printer';
import { loadSnapshot, saveSnapshot, type SnapshotStoreName } from '@/lib/offline-db';
import { registerOfflineSw } from '@/lib/offline-sw';
import { withTimeout } from '@/lib/with-timeout';
import { SharedRefresh } from '@/lib/shared-refresh';
import { collectPages, brazilDayBounds, brazilToday } from '@/lib/query-pages';
import { mergeOrderItems, isTerminalStatus, absorbDuplicateOrderItems, canDeleteOrder, consumeOrderDelete, consumeItemRemovals, allowItemRemoval, filterExplicitlyRemovedItems } from '@/lib/order-merge';
import { logAudit, setOfflineAuditEnqueuer } from '@/lib/audit';
import { toast } from 'sonner';
import React, { createContext, useContext, useState, useEffect, ReactNode, useCallback, useRef } from 'react';
import { Product, Order, Customer, TableInfo, Supplier, Sale, StockEntry, OrderItem, ProductCategory, DiscountCoupon, StoreSettings, PaymentSplit, ProductNoteOption } from '@/types';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { RealtimeChannel } from '@supabase/supabase-js';
import { PrintSettings } from '@/lib/escpos';
import { formatProductNameForTenant } from '@/lib/flavor-limits';

/** Canonical empty PrintSettings — all toggles off, all texts blank */
const EMPTY_PRINT_SETTINGS: PrintSettings = {
  address: '', document: '', documentType: 'cnpj', whatsapp: '',
  pixKey: '', instagram: '', thankMessage: 'Obrigado pela preferência!',
  showAddress: false, showDocument: false, showWhatsapp: false,
  showPixKey: false, showInstagram: false, showThankMessage: false,
  storeName: '',
};

export type RealtimeStatus = 'SUBSCRIBED' | 'CONNECTING' | 'RECONNECTING' | 'ERROR' | 'CLOSED';

interface StoreContextType {
  products: Product[];
  setProducts: React.Dispatch<React.SetStateAction<Product[]>>;
  categories: ProductCategory[];
  setCategories: React.Dispatch<React.SetStateAction<ProductCategory[]>>;
  orders: Order[];
  setOrders: React.Dispatch<React.SetStateAction<Order[]>>;
  confirmOrderSaved: (order: Order) => Promise<void>;
  customers: Customer[];
  setCustomers: React.Dispatch<React.SetStateAction<Customer[]>>;
  tables: TableInfo[];
  setTables: React.Dispatch<React.SetStateAction<TableInfo[]>>;
  suppliers: Supplier[];
  setSuppliers: React.Dispatch<React.SetStateAction<Supplier[]>>;
  sales: Sale[];
  setSales: React.Dispatch<React.SetStateAction<Sale[]>>;
  stockEntries: StockEntry[];
  setStockEntries: React.Dispatch<React.SetStateAction<StockEntry[]>>;
  coupons: DiscountCoupon[];
  setCoupons: React.Dispatch<React.SetStateAction<DiscountCoupon[]>>;
  noteOptions: ProductNoteOption[];
  setNoteOptions: React.Dispatch<React.SetStateAction<ProductNoteOption[]>>;
  settings: StoreSettings;
  setSettings: React.Dispatch<React.SetStateAction<StoreSettings>>;
  printSettings: PrintSettings;
  setPrintSettings: React.Dispatch<React.SetStateAction<PrintSettings>>;
  occupyTable: (tableNumber: number, orderId: string) => Promise<void>;
  freeTable: (tableNumber: number, orderId?: string) => Promise<void>;
  moveOrderTable: (orderId: string, toTable: number) => Promise<void>;
  transferOrderItems: (fromOrderId: string, toTable: number, items: { id: string; qty: number }[] | null, createIfMissing: boolean) => Promise<{ destOrderId: string; sourceClosed: boolean }>;
  completeSale: (order: Order) => void;
  deductStock: (items: OrderItem[]) => void;
  getCategoryById: (id: string) => ProductCategory | undefined;
  updateTableCount: (count: number) => void;
  isCashRegisterOpen: boolean;
  openCashRegisterOpenedAt: string | null;
  loading: boolean;
  realtimeStatus: RealtimeStatus;
  lastRealtimeEventTime: number | null;
  realtimeEventCounts: Record<string, number>;
  lastSyncError: string | null;
  fetchAll: () => Promise<void>;
  offlineFirstEnabled: boolean;
  isOnline: boolean;
  pendingSyncCount: number;
  deadLetterCount: number;
  isSyncingOutbox: boolean;
  pendingOrderIds: string[];
  pendingPrintItemIds: string[];
  enqueueOfflinePrintOrder: (order: Order) => boolean;
  markPrintItemsDispatched: (orderId: string, itemIds: string[]) => void;
  syncNow: () => Promise<void>;
}

const StoreContext = createContext<StoreContextType | null>(null);

// ============ DB <-> App mappers ============

export function sortProducts(prods: Product[], orderIds?: string[]): Product[] {
  if (orderIds && orderIds.length > 0) {
    const orderMap = new Map<string, number>();
    orderIds.forEach((id, idx) => orderMap.set(id, idx));
    return [...prods].sort((a, b) => {
      const idxA = orderMap.has(a.id) ? orderMap.get(a.id)! : (a.orderIndex ?? 999999);
      const idxB = orderMap.has(b.id) ? orderMap.get(b.id)! : (b.orderIndex ?? 999999);
      if (idxA !== idxB) return idxA - idxB;
      return (a.orderIndex ?? 0) - (b.orderIndex ?? 0);
    });
  }
  const hasOrderIndex = prods.some(p => p.orderIndex != null);
  if (!hasOrderIndex) return prods;
  return [...prods].sort((a, b) => (a.orderIndex ?? 999999) - (b.orderIndex ?? 999999));
}

function dbToProduct(r: any): Product {
  const inactiveIds = loadLS<string[]>('izy_inactive_products', []);
  const active = r.active !== undefined ? Boolean(r.active) : !inactiveIds.includes(r.id);
  const flavorRules = loadLS<Record<string, { flavorRequired?: boolean; flavorMin?: number | null; flavorMax?: number | null; defaultFlavors?: string[]; pizzaSizes?: any[]; isPizzaFlavor?: boolean; isCombo?: boolean }>>('izy_product_flavor_limits', {});
  const localRule = flavorRules[r.id];
  const flavorRequired = r.flavor_required !== undefined ? Boolean(r.flavor_required) : (localRule?.flavorRequired ?? false);
  const flavorMin = r.flavor_min !== undefined ? r.flavor_min : (localRule?.flavorMin ?? null);
  const flavorMax = r.flavor_max !== undefined ? r.flavor_max : (localRule?.flavorMax ?? null);
  const defaultFlavors = Array.isArray(r.default_flavors) ? r.default_flavors : (Array.isArray(localRule?.defaultFlavors) ? localRule.defaultFlavors : undefined);
  const pizzaSizes = Array.isArray(r.pizza_sizes) ? r.pizza_sizes : (Array.isArray(localRule?.pizzaSizes) ? localRule.pizzaSizes : undefined);
  const isPizzaFlavor = r.is_pizza_flavor !== undefined ? (r.is_pizza_flavor !== null ? Boolean(r.is_pizza_flavor) : undefined) : localRule?.isPizzaFlavor;
  const isCombo = r.is_combo !== undefined ? Boolean(r.is_combo) : localRule?.isCombo;
  return {
    id: r.id,
    name: r.name,
    description: r.description || undefined,
    price: Number(r.price),
    categoryId: r.category_id || '',
    type: r.type,
    unit: r.unit,
    stock: Number(r.stock),
    image: r.image || undefined,
    loyaltyEligible: r.loyalty_eligible ?? false,
    controlStock: r.control_stock ?? true,
    searchCode: r.search_code || undefined,
    costPrice: r.cost_price != null ? Number(r.cost_price) : undefined,
    minStock: Number(r.min_stock ?? 0),
    serviceFeeExempt: r.service_fee_exempt ?? false,
    printSector: r.print_sector || undefined,
    active,
    orderIndex: r.order_index != null ? Number(r.order_index) : undefined,
    flavorRequired,
    flavorMin,
    flavorMax,
    defaultFlavors,
    pizzaSizes,
    ...(isPizzaFlavor !== undefined ? { isPizzaFlavor } : {}),
    ...(isCombo !== undefined ? { isCombo } : {}),
  };
}
function dbToNoteOption(r: any): ProductNoteOption {
  return { id: r.id, name: r.name, type: r.type, price: Number(r.price), categoryIds: r.category_ids || [], active: r.active ?? true, classification: r.classification || 'additional' };
}
export function sortCategories(cats: ProductCategory[], orderIds?: string[]): ProductCategory[] {
  if (orderIds && orderIds.length > 0) {
    const orderMap = new Map<string, number>();
    orderIds.forEach((id, idx) => orderMap.set(id, idx));
    return [...cats].sort((a, b) => {
      const idxA = orderMap.has(a.id) ? orderMap.get(a.id)! : (a.orderIndex ?? 9999);
      const idxB = orderMap.has(b.id) ? orderMap.get(b.id)! : (b.orderIndex ?? 9999);
      if (idxA !== idxB) return idxA - idxB;
      return (a.orderIndex ?? 0) - (b.orderIndex ?? 0);
    });
  }
  return [...cats].sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
}

function dbToCategory(r: any): ProductCategory {
  const catConfigs = loadLS<Record<string, { isPizzaCategory?: boolean; pizzaSizes?: any[] }>>('izy_category_pizza_configs', {});
  const localCfg = catConfigs[r.id];
  const isPizzaCategory = r.is_pizza_category !== undefined ? Boolean(r.is_pizza_category) : localCfg?.isPizzaCategory;
  const pizzaSizes = Array.isArray(r.pizza_sizes) ? r.pizza_sizes : (Array.isArray(localCfg?.pizzaSizes) ? localCfg.pizzaSizes : undefined);
  return {
    id: r.id,
    name: r.name,
    printSector: r.print_sector || undefined,
    orderIndex: r.order_index != null ? Number(r.order_index) : undefined,
    flavorRequired: r.flavor_required ?? false,
    flavorMin: r.flavor_min ?? null,
    flavorMax: r.flavor_max ?? null,
    ...(isPizzaCategory !== undefined ? { isPizzaCategory } : {}),
    ...(pizzaSizes ? { pizzaSizes } : {}),
  };
}
function dbToCustomer(r: any): Customer {
  return { id: r.id, name: r.name, phone: r.phone, address: r.address, notes: r.notes, creditBalance: Number(r.credit_balance), loyaltyPoints: r.loyalty_points };
}
function dbToSupplier(r: any): Supplier {
  return { id: r.id, name: r.name, contact: r.contact };
}
export function dbToOrder(r: any): Order {
  return {
    id: r.id, openedBy: r.opened_by || undefined, openedByName: r.opened_by_name || undefined,
    items: r.items as OrderItem[], total: Number(r.total), orderType: r.order_type, status: r.status,
    tableNumber: r.table_number || undefined, customerId: r.customer_id || undefined,
    customerName: r.customer_name || undefined, customerPhone: r.customer_phone || undefined,
    customerAddress: r.customer_address || undefined, deliveryFee: r.delivery_fee ? Number(r.delivery_fee) : undefined,
    deliveryStatus: r.delivery_status || undefined, orderSource: r.order_source || undefined,
    motoboyName: r.motoboy_name || undefined, paymentMethod: r.payment_method || undefined,
    paymentSplits: r.payment_splits as any || undefined, discount: r.discount ? Number(r.discount) : undefined,
    discountType: r.discount_type || undefined, couponId: r.coupon_id || undefined,
    createdAt: r.created_at, heldAt: r.held_at || undefined, completedAt: r.completed_at || undefined,
    loyaltyRedemptions: r.loyalty_redemptions || undefined,
    pickupPerson: r.pickup_person || undefined,
    productionTime: r.production_time || undefined,
    pickupTime: r.pickup_time || undefined,
    pickupNotes: r.pickup_notes || undefined,
    serviceFee: r.service_fee ? Number(r.service_fee) : undefined,
    isLocked: r.status === 'segurado',
  };
}
function dbToSale(r: any): Sale {
  return { id: r.id, orderId: r.order_id, total: Number(r.total), paymentMethod: r.payment_method, customerId: r.customer_id || undefined, date: r.date, items: r.items as OrderItem[], paymentSplits: r.payment_splits as PaymentSplit[] | undefined };
}
function dbToStockEntry(r: any): StockEntry {
  return { id: r.id, productId: r.product_id, quantity: Number(r.quantity), supplierId: r.supplier_id || '', date: r.date };
}
function dbToTable(r: any): TableInfo {
  return { number: r.number, status: r.status, orderId: r.order_id || undefined };
}
function dbToCoupon(r: any): DiscountCoupon {
  return { id: r.id, code: r.code, type: r.type, value: Number(r.value), active: r.active, minOrder: r.min_order ? Number(r.min_order) : undefined, expiresAt: r.expires_at || undefined };
}

function loadLS<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const item = localStorage.getItem(key);
    return item ? JSON.parse(item) : fallback;
  } catch {
    return fallback;
  }
}

function saveLS(key: string, value: any) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch { }
}

const PENDING_GRACE_MS = 8000;

export function StoreProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const offlineFirstEnabled = isOfflineFirstEnabled(user?.tenantSlug);
  const durableOrdersEnabled = usesDurableOrderOutbox(user?.tenantSlug);
  const [loading, setLoading] = useState(true);
  const [isOnline, setIsOnline] = useState<boolean>(() => typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [deadLetterCount, setDeadLetterCount] = useState(0);
  const [isSyncingOutbox, setIsSyncingOutbox] = useState(false);
  const [pendingOrderIds, setPendingOrderIds] = useState<string[]>([]);
  const [pendingPrintItemIds, setPendingPrintItemIds] = useState<string[]>([]);
  const [products, setProducts] = useState<Product[]>(() => {
    if (offlineFirstEnabled) return [];
    const loaded = loadLS<Product[]>('izy_products', []);
    const orderIds = loadLS<string[]>('izy_products_order', []);
    return sortProducts(loaded, orderIds);
  });
  const [categories, setCategories] = useState<ProductCategory[]>(() => {
    if (offlineFirstEnabled) return [];
    const loaded = loadLS<ProductCategory[]>('izy_categories', []);
    const orderIds = loadLS<string[]>('izy_categories_order', []);
    return sortCategories(loaded, orderIds);
  });
  const [orders, setOrders] = useState<Order[]>(() => (offlineFirstEnabled ? [] : loadLS('izy_orders', [])));
  const [customers, setCustomers] = useState<Customer[]>(() => (offlineFirstEnabled ? [] : loadLS('izy_customers', [])));
  const [tables, setTables] = useState<TableInfo[]>(() => (offlineFirstEnabled ? [] : loadLS('izy_tables', [])));
  const [suppliers, setSuppliers] = useState<Supplier[]>(() => (offlineFirstEnabled ? [] : loadLS('izy_suppliers', [])));
  const [sales, setSales] = useState<Sale[]>(() => (offlineFirstEnabled ? [] : loadLS('izy_sales', [])));
  const [stockEntries, setStockEntries] = useState<StockEntry[]>(() => (offlineFirstEnabled ? [] : loadLS('izy_stock_entries', [])));
  const [coupons, setCoupons] = useState<DiscountCoupon[]>(() => (offlineFirstEnabled ? [] : loadLS('izy_coupons', [])));
  const [noteOptions, setNoteOptions] = useState<ProductNoteOption[]>(() => (offlineFirstEnabled ? [] : loadLS('izy_note_options', [])));
  const [settings, setSettings] = useState<StoreSettings>({ tableCount: 20 });
  const [printSettings, setPrintSettings] = useState<PrintSettings>({ ...EMPTY_PRINT_SETTINGS });
  const [isCashRegisterOpen, setIsCashRegisterOpen] = useState(false);
  const [openCashRegisterOpenedAt, setOpenCashRegisterOpenedAt] = useState<string | null>(null);

  // Realtime diagnostics state
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>('CONNECTING');
  const [lastRealtimeEventTime, setLastRealtimeEventTime] = useState<number | null>(null);
  const [realtimeEventCounts, setRealtimeEventCounts] = useState<Record<string, number>>({});
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const orderOutbox = React.useMemo(() => durableOrdersEnabled && user?.tenantId
    ? new OrderOutbox(localStorage, user.tenantId) : null, [durableOrdersEnabled, user?.tenantId]);
  const syncOutbox = React.useMemo(() => offlineFirstEnabled && user?.tenantId
    ? new SyncOutbox(localStorage, user.tenantId) : null, [offlineFirstEnabled, user?.tenantId]);
  const drainingRef = useRef<Promise<void> | null>(null);
  const syncDrainingRef = useRef<Promise<void> | null>(null);
  const backoffAttemptRef = useRef(0);
  const backoffTimerRef = useRef<number | null>(null);

  const persistSnapshot = useCallback((store: SnapshotStoreName, entity: string, legacyKey: string, data: unknown) => {
    if (offlineFirstEnabled && user?.tenantId) {
      void saveSnapshot(store, user.tenantId, entity, data);
    } else {
      saveLS(legacyKey, data);
    }
  }, [offlineFirstEnabled, user?.tenantId]);

  const refreshOutboxMetrics = useCallback(() => {
    if (!offlineFirstEnabled) {
      setPendingSyncCount(0);
      setDeadLetterCount(0);
      setPendingOrderIds([]);
      setPendingPrintItemIds([]);
      return;
    }
    try {
      const ordEntries = orderOutbox?.list() ?? [];
      const syncEntries = syncOutbox?.list() ?? [];
      const deadEntries = syncOutbox?.listDeadLetter() ?? [];
      const orderIds = new Set<string>();
      ordEntries.forEach(e => orderIds.add(e.order.id));
      syncEntries.forEach(e => {
        if (e.entity === 'sale') orderIds.add(e.payload.order.id);
        if (e.entity === 'print_order') orderIds.add(e.payload.orderId);
      });
      setPendingSyncCount(ordEntries.length + syncEntries.length);
      setDeadLetterCount(deadEntries.length);
      setPendingOrderIds([...orderIds]);
      setPendingPrintItemIds(syncOutbox ? syncOutbox.listPendingPrintItemIds() : []);
    } catch {
      // Ignore transient parse failures in metrics
    }
  }, [offlineFirstEnabled, orderOutbox, syncOutbox]);

  const enqueueOfflinePrintOrder = useCallback((order: Order): boolean => {
    if (!offlineFirstEnabled || !syncOutbox) return false;
    const entry = syncOutbox.enqueuePrintOrder(order, {
      createdBy: user?.id ?? null,
      deviceLabel: getDeviceLabel(),
    });
    refreshOutboxMetrics();
    return Boolean(entry);
  }, [offlineFirstEnabled, syncOutbox, user?.id, refreshOutboxMetrics]);

  const markPrintItemsDispatched = useCallback((orderId: string, itemIds: string[]) => {
    if (!offlineFirstEnabled || !syncOutbox) return;
    syncOutbox.markPrintItemsDispatched(orderId, itemIds);
  }, [offlineFirstEnabled, syncOutbox]);

  useEffect(() => {
    refreshOutboxMetrics();
  }, [refreshOutboxMetrics]);

  useEffect(() => {
    if (!offlineFirstEnabled) return;
    void registerOfflineSw(user?.tenantSlug);
  }, [offlineFirstEnabled, user?.tenantSlug]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (!offlineFirstEnabled || !syncOutbox) {
      setOfflineAuditEnqueuer(null);
      return;
    }
    setOfflineAuditEnqueuer((params) => {
      syncOutbox.enqueueAudit({
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId,
        details: params.details,
      });
      refreshOutboxMetrics();
    });
    return () => setOfflineAuditEnqueuer(null);
  }, [offlineFirstEnabled, syncOutbox, refreshOutboxMetrics]);
  const sharedRefresh = React.useMemo(() => new SharedRefresh(), [user?.id, user?.tenantId]);
  const activeRefreshRef = useRef(sharedRefresh);
  activeRefreshRef.current = sharedRefresh;

  const channelRef = useRef<RealtimeChannel | null>(null);
  const broadcastSubscribedRef = useRef(false);
  const dbChannelRef = useRef<RealtimeChannel | null>(null);
  const tenantIdRef = useRef<string | undefined>(undefined);
  const tabIdRef = useRef<string>(Math.random().toString(36).slice(2));
  const broadcastRef = useRef<BroadcastChannel | null>(null);
  const pendingIdsRef = useRef<Map<string, number>>(new Map());
  const retryDelayRef = useRef<number>(1000);
  const reconnectTimerRef = useRef<NodeJS.Timeout | null>(null);
  const subscriptionsStartingRef = useRef(false);
  const realtimeStatusRef = useRef<RealtimeStatus>('CONNECTING');
  realtimeStatusRef.current = realtimeStatus;

  // Track local modifications with timestamp
  const markPending = useCallback((id: string | number) => {
    if (!id) return;
    pendingIdsRef.current.set(String(id), Date.now());
  }, []);

  const clearPending = useCallback((id: string | number) => {
    if (!id) return;
    pendingIdsRef.current.delete(String(id));
  }, []);

  const isPendingLocalChange = useCallback((id: string | number) => {
    if (!id) return false;
    const ts = pendingIdsRef.current.get(String(id));
    if (!ts) return false;
    if (Date.now() - ts > PENDING_GRACE_MS) {
      pendingIdsRef.current.delete(String(id));
      return false;
    }
    return true;
  }, []);

  const recordRealtimeEvent = useCallback((table: string) => {
    const now = Date.now();
    setLastRealtimeEventTime(now);
    setRealtimeEventCounts(prev => ({
      ...prev,
      [table]: (prev[table] || 0) + 1,
    }));
  }, []);

  // Per-entity sequence numbers to discard stale out-of-order DB responses
  const seqRef = useRef<{ [entity: string]: number }>({
    categories: 0, products: 0, customers: 0, suppliers: 0,
    orders: 0, sales: 0, stockEntries: 0, tables: 0,
    coupons: 0, noteOptions: 0, settings: 0,
  });
  const serverLoadedRef = useRef<Record<string, boolean>>({});

  // Debounce timers for burst events
  const debounceTimersRef = useRef<{ [entity: string]: NodeJS.Timeout }>({});

  const debounceFetch = useCallback((entity: string, fetchFn: () => Promise<void>, delay = 300) => {
    const key = entity === 'orders' || entity === 'tables' ? 'tablesAndOrders' : entity;
    const keys = key === 'all'
      ? ['categories', 'products', 'customers', 'suppliers', 'sales', 'stockEntries', 'tablesAndOrders', 'coupons', 'noteOptions', 'settings']
      : [key];
    // Invalidate now, not after debounce: changes during a read need a trailing read.
    keys.forEach(k => sharedRefresh.invalidate(k));
    entity = key;
    if (debounceTimersRef.current[entity]) {
      clearTimeout(debounceTimersRef.current[entity]);
    }
    debounceTimersRef.current[entity] = setTimeout(() => {
      delete debounceTimersRef.current[entity];
      void fetchFn().catch(err => console.warn('[StoreContext] refresh error:', err));
    }, delay);
  }, [sharedRefresh]);

  const notifyCrossTabSync = useCallback((entities: string[]) => {
    try {
      broadcastRef.current?.postMessage({
        type: 'IZYFOOD_SYNC_UPDATE',
        tenantId: user?.tenantId, entities,
        senderId: tabIdRef.current,
        timestamp: Date.now(),
      });
    } catch { }
    try {
      if (channelRef.current && broadcastSubscribedRef.current) {
        channelRef.current.send({
          type: 'broadcast',
          event: 'store_update',
          payload: { senderId: tabIdRef.current, timestamp: Date.now(), tenantId: user?.tenantId, entities },
        });
      }
    } catch { }
  }, [user?.tenantId]);

  // Granular Entity Fetchers
  const readCategories = useCallback(async () => {
    if (activeRefreshRef.current !== sharedRefresh) return;
    const timer = debounceTimersRef.current.categories;
    if (timer) { clearTimeout(timer); delete debounceTimersRef.current.categories; }
    const currentSeq = ++seqRef.current.categories;
    let res = await supabase.from('categories').select('*').eq('tenant_id', user?.tenantId || '').order('order_index' as any, { ascending: true, nullsFirst: false });
    if (res.error) {
      res = await supabase.from('categories').select('*').eq('tenant_id', user?.tenantId || '');
    }
    const cats = res.data;
    if (activeRefreshRef.current !== sharedRefresh || seqRef.current.categories !== currentSeq) return;
    if (!res.error && cats) {
      serverLoadedRef.current.categories = true;
      setCategories(prev => {
        const orderIds = loadLS<string[]>('izy_categories_order', []);
        const dbCats = cats.map(dbToCategory);
        const dbIds = new Set(dbCats.map(c => c.id));
        const pendingLocal = prev.filter(c => !dbIds.has(c.id) && isPendingLocalChange(c.id));
        const merged = sortCategories([...dbCats, ...pendingLocal], orderIds);
        persistSnapshot('catalog_snapshots', 'categories', 'izy_categories', merged);
        if (user?.tenantSlug === 'pastelao-junin') {
          setProducts(prevProds => {
            let changed = false;
            const updated = prevProds.map(p => {
              const formattedName = formatProductNameForTenant(p.name, p.categoryId, merged, user?.tenantSlug);
              if (formattedName !== p.name) {
                changed = true;
                return { ...p, name: formattedName };
              }
              return p;
            });
            if (changed) persistSnapshot('catalog_snapshots', 'products', 'izy_products', updated);
            return changed ? updated : prevProds;
          });
        }
        return merged;
      });
    }
  }, [sharedRefresh, isPendingLocalChange, persistSnapshot]);

  const fetchCategories = useCallback((fresh = false) => {
    const timer = debounceTimersRef.current.categories;
    if (timer) { clearTimeout(timer); delete debounceTimersRef.current.categories; }
    if (activeRefreshRef.current !== sharedRefresh) return Promise.resolve();
    return sharedRefresh.run('categories', readCategories, fresh);
  }, [sharedRefresh, readCategories]);

  const readProducts = useCallback(async () => {
    if (activeRefreshRef.current !== sharedRefresh) return;
    const timer = debounceTimersRef.current.products;
    if (timer) { clearTimeout(timer); delete debounceTimersRef.current.products; }
    const currentSeq = ++seqRef.current.products;
    let res = await supabase.from('products').select('*').eq('tenant_id', user?.tenantId || '').order('order_index' as any, { ascending: true, nullsFirst: false });
    if (res.error) {
      res = await supabase.from('products').select('*').eq('tenant_id', user?.tenantId || '');
    }
    const prods = res.data;
    if (activeRefreshRef.current !== sharedRefresh || seqRef.current.products !== currentSeq) return;
    if (!res.error && prods) {
      serverLoadedRef.current.products = true;
      setProducts(prev => {
        const orderIds = loadLS<string[]>('izy_products_order', []);
        const dbProds = prods.map(dbToProduct);
        const dbIds = new Set(dbProds.map(p => p.id));
        const pendingLocal = prev.filter(p => !dbIds.has(p.id) && isPendingLocalChange(p.id));
        const merged = sortProducts([...dbProds, ...pendingLocal], orderIds);
        const formatted = (user?.tenantSlug === 'pastelao-junin')
          ? merged.map(p => {
              const formattedName = formatProductNameForTenant(p.name, p.categoryId, categoriesRef.current, user?.tenantSlug);
              return formattedName !== p.name ? { ...p, name: formattedName } : p;
            })
          : merged;
        saveLS('izy_products', formatted);
        if (offlineFirstEnabled && user?.tenantId) {
          void saveSnapshot('catalog_snapshots', user.tenantId, 'products', formatted);
        }
        return formatted;
      });
    }
  }, [sharedRefresh, isPendingLocalChange, offlineFirstEnabled, user?.tenantId]);

  const fetchProducts = useCallback((fresh = false) => {
    const timer = debounceTimersRef.current.products;
    if (timer) { clearTimeout(timer); delete debounceTimersRef.current.products; }
    if (activeRefreshRef.current !== sharedRefresh) return Promise.resolve();
    return sharedRefresh.run('products', readProducts, fresh);
  }, [sharedRefresh, readProducts]);

  const readCustomers = useCallback(async () => {
    if (activeRefreshRef.current !== sharedRefresh) return;
    const timer = debounceTimersRef.current.customers;
    if (timer) { clearTimeout(timer); delete debounceTimersRef.current.customers; }
    const currentSeq = ++seqRef.current.customers;
    const { data: custs, error: custsErr } = await supabase.from('customers').select('*').eq('tenant_id', user?.tenantId || '');
    if (activeRefreshRef.current !== sharedRefresh || seqRef.current.customers !== currentSeq) return;
    if (!custsErr && custs) {
      serverLoadedRef.current.customers = true;
      setCustomers(prev => {
        const dbCusts = custs.map(dbToCustomer);
        const dbIds = new Set(dbCusts.map(c => c.id));
        const pendingLocal = prev.filter(c => !dbIds.has(c.id) && isPendingLocalChange(c.id));
        const merged = [...dbCusts, ...pendingLocal];
        persistSnapshot('catalog_snapshots', 'customers', 'izy_customers', merged);
        return merged;
      });
    }
  }, [sharedRefresh, isPendingLocalChange, persistSnapshot]);

  const fetchCustomers = useCallback((fresh = false) => {
    const timer = debounceTimersRef.current.customers;
    if (timer) { clearTimeout(timer); delete debounceTimersRef.current.customers; }
    if (activeRefreshRef.current !== sharedRefresh) return Promise.resolve();
    return sharedRefresh.run('customers', readCustomers, fresh);
  }, [sharedRefresh, readCustomers]);

  const readSuppliers = useCallback(async () => {
    if (activeRefreshRef.current !== sharedRefresh) return;
    const timer = debounceTimersRef.current.suppliers;
    if (timer) { clearTimeout(timer); delete debounceTimersRef.current.suppliers; }
    const currentSeq = ++seqRef.current.suppliers;
    const { data: supps, error: suppsErr } = await supabase.from('suppliers').select('*').eq('tenant_id', user?.tenantId || '');
    if (activeRefreshRef.current !== sharedRefresh || seqRef.current.suppliers !== currentSeq) return;
    if (!suppsErr && supps) {
      serverLoadedRef.current.suppliers = true;
      setSuppliers(prev => {
        const dbSupps = supps.map(dbToSupplier);
        const dbIds = new Set(dbSupps.map(s => s.id));
        const pendingLocal = prev.filter(s => !dbIds.has(s.id) && isPendingLocalChange(s.id));
        const merged = [...dbSupps, ...pendingLocal];
        persistSnapshot('catalog_snapshots', 'suppliers', 'izy_suppliers', merged);
        return merged;
      });
    }
  }, [sharedRefresh, isPendingLocalChange, persistSnapshot]);

  const fetchSuppliers = useCallback((fresh = false) => {
    const timer = debounceTimersRef.current.suppliers;
    if (timer) { clearTimeout(timer); delete debounceTimersRef.current.suppliers; }
    if (activeRefreshRef.current !== sharedRefresh) return Promise.resolve();
    return sharedRefresh.run('suppliers', readSuppliers, fresh);
  }, [sharedRefresh, readSuppliers]);

  const readSales = useCallback(async () => {
    if (activeRefreshRef.current !== sharedRefresh) return;
    const timer = debounceTimersRef.current.sales;
    if (timer) { clearTimeout(timer); delete debounceTimersRef.current.sales; }
    const currentSeq = ++seqRef.current.sales;
    const bounds = brazilDayBounds(brazilToday());
    const sls = await collectPages<any>((offset, size) => supabase.from('sales').select('*').eq('tenant_id', user?.tenantId || '').gte('date', bounds.from).lte('date', bounds.to).order('date', { ascending: false }).order('id', { ascending: false }).range(offset, offset + size - 1));
    if (activeRefreshRef.current !== sharedRefresh || seqRef.current.sales !== currentSeq) return;
    if (sls) {
      serverLoadedRef.current.sales = true;
      const parsedSls = sls.map(dbToSale);
      const pendingSaleMap = new Map<string, Sale>();
      if (syncOutbox) {
        for (const entry of syncOutbox.list()) {
          if (entry.entity === 'sale') {
            pendingSaleMap.set(entry.payload.order.id, {
              id: entry.payload.saleId,
              orderId: entry.payload.order.id,
              total: entry.payload.order.total,
              paymentMethod: entry.payload.order.paymentMethod || 'dinheiro',
              customerId: entry.payload.order.customerId,
              date: entry.payload.completedAt,
              items: entry.payload.order.items,
              paymentSplits: entry.payload.order.paymentSplits,
            });
          }
        }
      }
      const existingOrderIds = new Set(parsedSls.map(s => s.orderId));
      const optimisticPending = [...pendingSaleMap.values()].filter(s => !existingOrderIds.has(s.orderId));
      const mergedSales = [...optimisticPending, ...parsedSls];
      setSales(mergedSales);
      persistSnapshot('operational_snapshots', 'sales', 'izy_sales', mergedSales);
    }
  }, [sharedRefresh, syncOutbox, persistSnapshot]);

  const fetchSales = useCallback((fresh = false) => {
    const timer = debounceTimersRef.current.sales;
    if (timer) { clearTimeout(timer); delete debounceTimersRef.current.sales; }
    if (activeRefreshRef.current !== sharedRefresh) return Promise.resolve();
    return sharedRefresh.run('sales', readSales, fresh);
  }, [sharedRefresh, readSales]);

  const readStockEntries = useCallback(async () => {
    if (activeRefreshRef.current !== sharedRefresh) return;
    const timer = debounceTimersRef.current.stockEntries;
    if (timer) { clearTimeout(timer); delete debounceTimersRef.current.stockEntries; }
    const currentSeq = ++seqRef.current.stockEntries;
    const { data: stks, error: stksErr } = await supabase.from('stock_entries').select('*').eq('tenant_id', user?.tenantId || '').order('date', { ascending: false });
    if (activeRefreshRef.current !== sharedRefresh || seqRef.current.stockEntries !== currentSeq) return;
    if (!stksErr && stks) {
      serverLoadedRef.current.stockEntries = true;
      const parsedStks = stks.map(dbToStockEntry);
      setStockEntries(parsedStks);
      persistSnapshot('catalog_snapshots', 'stock_entries', 'izy_stock_entries', parsedStks);
    }
  }, [sharedRefresh, persistSnapshot]);

  const fetchStockEntries = useCallback((fresh = false) => {
    const timer = debounceTimersRef.current.stockEntries;
    if (timer) { clearTimeout(timer); delete debounceTimersRef.current.stockEntries; }
    if (activeRefreshRef.current !== sharedRefresh) return Promise.resolve();
    return sharedRefresh.run('stockEntries', readStockEntries, fresh);
  }, [sharedRefresh, readStockEntries]);

  const ordersRef = useRef(orders);
  ordersRef.current = orders;

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const readTablesAndOrders = useCallback(async () => {
    if (activeRefreshRef.current !== sharedRefresh) return;
    const timer = debounceTimersRef.current.tablesAndOrders;
    if (timer) { clearTimeout(timer); delete debounceTimersRef.current.tablesAndOrders; }
    const currentSeqTables = ++seqRef.current.tables;
    const currentSeqOrders = ++seqRef.current.orders;

    const tenantId = user?.tenantId || tenantIdRef.current;

    if (!tenantId) return;
    let tbls: any[];
    let ords: any[];
    try {
      [tbls, ords] = await Promise.all([
        collectPages<any>((offset, size) => supabase.from('store_tables').select('*').eq('tenant_id', tenantId).order('number').range(offset, offset + size - 1)),
        collectPages<any>((offset, size) => supabase.from('orders').select('*').eq('tenant_id', tenantId).in('status', ['aberto', 'segurado', 'pronto']).order('created_at', { ascending: false }).order('id', { ascending: false }).range(offset, offset + size - 1)),
      ]);
      // Check every linked order, including closed ones, plus previously open orders
      // that vanished from the active query (payment, deletion, or transfer elsewhere).
      const activeIds = new Set(ords.map(o => o.id));
      const checkIds = [...new Set<string>([
        ...tbls.map(t => t.order_id).filter(Boolean),
        ...ordersRef.current.filter(o => !isTerminalStatus(o.status)).map(o => o.id),
      ])].filter(id => !activeIds.has(id));
      for (let i = 0; i < checkIds.length; i += 100) {
        const { data, error } = await supabase.from('orders').select('*').eq('tenant_id', tenantId).in('id', checkIds.slice(i, i + 100));
        if (error || !data) throw error || new Error('Não foi possível conferir os pedidos vinculados.');
        ords.push(...data);
      }
    } catch (error) {
      console.warn('[fetchTablesAndOrders] resposta ignorada:', error);
      return;
    }
    if (activeRefreshRef.current !== sharedRefresh || seqRef.current.tables !== currentSeqTables || seqRef.current.orders !== currentSeqOrders) return;

    // 1. Process Orders
    serverLoadedRef.current.orders = true;
    serverLoadedRef.current.tables = true;
    const parsedDbOrds = (ords || []).map(dbToOrder);
    // Calcula a lista final antes de montar as mesas (o updater do React pode rodar depois).
    const dbIds = new Set(parsedDbOrds.map(o => o.id));
    const fetchedOrders: Order[] = [
      ...parsedDbOrds,
      ...ordersRef.current.filter(o =>
        o.status !== 'cancelado' &&
        o.status !== 'concluido' &&
        o.status !== 'finalizado' &&
        !dbIds.has(o.id) &&
        isPendingLocalChange(o.id)
      ),
    ];
    const nextOrdersBase = orderOutbox ? reconcilePendingOrders(fetchedOrders, orderOutbox.list()) : fetchedOrders;
    const pendingSaleMap = new Map<string, { order: Order; completedAt: string }>();
    if (syncOutbox) {
      for (const entry of syncOutbox.list()) {
        if (entry.entity === 'sale') {
          pendingSaleMap.set(entry.payload.order.id, { order: entry.payload.order, completedAt: entry.payload.completedAt });
        }
      }
    }
    const nextOrders = pendingSaleMap.size > 0
      ? nextOrdersBase.map(o => {
          const pendingSale = pendingSaleMap.get(o.id);
          return pendingSale
            ? { ...o, status: 'finalizado' as const, isLocked: false, heldAt: undefined, completedAt: pendingSale.completedAt }
            : o;
        })
      : nextOrdersBase;
    ordersRef.current = nextOrders;
    persistSnapshot('operational_snapshots', 'orders', 'izy_orders', nextOrders);
    setOrders(nextOrders);


    // 2. Process Tables based on DB tables & nextOrders
    const tableOrderMap = new Map<number, string>();
    nextOrders.forEach(o => {
      if (o.orderType === 'mesa' && o.tableNumber && o.status !== 'cancelado' && o.status !== 'concluido' && o.status !== 'finalizado') {
        const hasContent = (o.items && o.items.length > 0) || (o.total && o.total > 0) || o.isLocked || o.status === 'segurado';
        if (hasContent) {
          tableOrderMap.set(Number(o.tableNumber), o.id);
        }
      }
    });

    setTables(prev => {
      const tableMap = new Map<number, TableInfo>();
      // Mesas acima do padrão (ex.: 21-30) não podem sumir enquanto as configurações ainda carregam.
      const maxDbTable = (tbls || []).reduce((m: number, t: any) => Math.max(m, Number(t.number) || 0), 0);
      const maxTableCount = Math.max(5, settingsRef.current?.tableCount || 20, maxDbTable);

      if (tbls && tbls.length > 0) {
        tbls.forEach(t => {
          const tableObj = dbToTable(t);
          if (tableObj.number <= maxTableCount) {
            tableMap.set(tableObj.number, tableObj);
          }
        });
      } else {
        for (let i = 1; i <= maxTableCount; i++) {
          tableMap.set(i, { number: i, status: 'available' });
        }
      }

      tableOrderMap.forEach((orderId, tableNum) => {
        if (tableNum <= maxTableCount) {
          const existing = tableMap.get(tableNum);
          tableMap.set(tableNum, {
            number: tableNum,
            status: 'occupied',
            orderId: orderId || existing?.orderId,
          });
        }
      });

      tableMap.forEach((table, num) => {
        if (table.status === 'occupied' && !tableOrderMap.has(num)) {
          const hasPendingChange = isPendingLocalChange(num) || (table.orderId && isPendingLocalChange(table.orderId));
          // Só libera quando o pedido vinculado foi realmente finalizado/cancelado.
          // Pedido ausente na consulta (ainda gravando) mantém a mesa ocupada.
          const linked = table.orderId ? nextOrders.find(o => o.id === table.orderId) : undefined;
          const linkedFinished = !!linked && (linked.status === 'cancelado' || linked.status === 'concluido' || linked.status === 'finalizado' || !!linked.completedAt);
          if (!hasPendingChange && linkedFinished) {
            tableMap.set(num, { ...table, status: 'available', orderId: undefined });
          }
        }
      });

      const merged = Array.from(tableMap.values()).sort((a, b) => a.number - b.number);
      persistSnapshot('operational_snapshots', 'tables', 'izy_tables', merged);
      return merged;
    });
  }, [sharedRefresh, isPendingLocalChange, user?.tenantId, orderOutbox, syncOutbox, persistSnapshot]);

  const fetchTablesAndOrders = useCallback((fresh = false) => {
    const timer = debounceTimersRef.current.tablesAndOrders;
    if (timer) { clearTimeout(timer); delete debounceTimersRef.current.tablesAndOrders; }
    if (activeRefreshRef.current !== sharedRefresh) return Promise.resolve();
    return sharedRefresh.run('tablesAndOrders', readTablesAndOrders, fresh);
  }, [sharedRefresh, readTablesAndOrders]);

  const fetchOrders = fetchTablesAndOrders;
  const fetchTables = fetchTablesAndOrders;

  const readCoupons = useCallback(async () => {
    if (activeRefreshRef.current !== sharedRefresh) return;
    const timer = debounceTimersRef.current.coupons;
    if (timer) { clearTimeout(timer); delete debounceTimersRef.current.coupons; }
    const currentSeq = ++seqRef.current.coupons;
    const { data: cpns, error: cpnsErr } = await supabase.from('coupons').select('*').eq('tenant_id', user?.tenantId || '');
    if (activeRefreshRef.current !== sharedRefresh || seqRef.current.coupons !== currentSeq) return;
    if (!cpnsErr && cpns) {
      serverLoadedRef.current.coupons = true;
      const parsedCpns = cpns.map(dbToCoupon);
      setCoupons(parsedCpns);
      persistSnapshot('catalog_snapshots', 'coupons', 'izy_coupons', parsedCpns);
    }
  }, [sharedRefresh, persistSnapshot]);

  const fetchCoupons = useCallback((fresh = false) => {
    const timer = debounceTimersRef.current.coupons;
    if (timer) { clearTimeout(timer); delete debounceTimersRef.current.coupons; }
    if (activeRefreshRef.current !== sharedRefresh) return Promise.resolve();
    return sharedRefresh.run('coupons', readCoupons, fresh);
  }, [sharedRefresh, readCoupons]);

  const readNoteOptions = useCallback(async () => {
    if (activeRefreshRef.current !== sharedRefresh) return;
    const timer = debounceTimersRef.current.noteOptions;
    if (timer) { clearTimeout(timer); delete debounceTimersRef.current.noteOptions; }
    const currentSeq = ++seqRef.current.noteOptions;
    const { data: opts, error: optsErr } = await supabase.from('product_note_options').select('*').eq('tenant_id', user?.tenantId || '');
    if (activeRefreshRef.current !== sharedRefresh || seqRef.current.noteOptions !== currentSeq) return;
    if (!optsErr && opts) {
      serverLoadedRef.current.noteOptions = true;
      setNoteOptions(prev => {
        const dbOpts = opts.map(dbToNoteOption);
        const dbIds = new Set(dbOpts.map(o => o.id));
        const pendingLocal = prev.filter(o => !dbIds.has(o.id) && isPendingLocalChange(o.id));
        const merged = [...dbOpts, ...pendingLocal];
        persistSnapshot('catalog_snapshots', 'note_options', 'izy_note_options', merged);
        return merged;
      });
    }
  }, [sharedRefresh, isPendingLocalChange, persistSnapshot]);

  const fetchNoteOptions = useCallback((fresh = false) => {
    const timer = debounceTimersRef.current.noteOptions;
    if (timer) { clearTimeout(timer); delete debounceTimersRef.current.noteOptions; }
    if (activeRefreshRef.current !== sharedRefresh) return Promise.resolve();
    return sharedRefresh.run('noteOptions', readNoteOptions, fresh);
  }, [sharedRefresh, readNoteOptions]);

  const readSettings = useCallback(async () => {
    if (activeRefreshRef.current !== sharedRefresh) return;
    const timer = debounceTimersRef.current.settings;
    if (timer) { clearTimeout(timer); delete debounceTimersRef.current.settings; }
    const currentSeq = ++seqRef.current.settings;
    const tenantId = user?.tenantId;
    tenantIdRef.current = tenantId;
    const lsKey = tenantId ? `print_settings_${tenantId}` : null;

    const [{ data: setts, error: settsErr }, { data: cashRegs, error: cashErr }, tenantNameRes] = await Promise.all([
      tenantId
        ? supabase.from('store_settings').select('*').eq('tenant_id', tenantId).limit(1)
        : supabase.from('store_settings').select('*').limit(1),
      supabase
        .from('cash_registers')
        .select('id, opened_at')
        .is('closed_at', null)
        .order('opened_at', { ascending: false })
        .limit(1),
      tenantId
        ? supabase.from('tenants').select('name').eq('id', tenantId).limit(1).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);

    if (activeRefreshRef.current !== sharedRefresh || seqRef.current.settings !== currentSeq) return;

    if (!settsErr && setts && setts.length > 0) {
      serverLoadedRef.current.settings = true;
      const nextSettings: StoreSettings = {
        tableCount: setts[0].table_count,
        serviceFeePercentage: setts[0].service_fee_percentage ? Number(setts[0].service_fee_percentage) : undefined,
      };
      setSettings(nextSettings);
      persistSnapshot('catalog_snapshots', 'settings', 'izy_settings', nextSettings);
      const tenantName = (tenantNameRes as any)?.data?.name || '';
      const dbPs = (setts[0] as any).print_settings;
      if (dbPs && typeof dbPs === 'object' && Object.keys(dbPs).length > 0) {
        const merged: PrintSettings = { ...EMPTY_PRINT_SETTINGS, ...dbPs, storeName: tenantName };
        setPrintSettings(merged);
        if (offlineFirstEnabled && tenantId) {
          void saveSnapshot('catalog_snapshots', tenantId, 'print_settings', merged);
        }
        if (lsKey) {
          localStorage.setItem(lsKey, JSON.stringify(merged));
          (window as any).__printSettingsCache = merged;
        }
        if (Array.isArray(dbPs.categories_order) && dbPs.categories_order.length > 0) {
          saveLS('izy_categories_order', dbPs.categories_order);
          setCategories(prev => sortCategories(prev, dbPs.categories_order));
        }
        if (dbPs.category_pizza_configs && typeof dbPs.category_pizza_configs === 'object') {
          saveLS('izy_category_pizza_configs', dbPs.category_pizza_configs);
          const catMap = dbPs.category_pizza_configs;
          setCategories(prev => {
            const nextCats = prev.map(c => {
              const cfg = catMap[c.id];
              if (!cfg) return c;
              return {
                ...c,
                ...(cfg.isPizzaCategory !== undefined ? { isPizzaCategory: Boolean(cfg.isPizzaCategory) } : {}),
                ...(Array.isArray(cfg.pizzaSizes) ? { pizzaSizes: cfg.pizzaSizes } : {}),
              };
            });
            persistSnapshot('catalog_snapshots', 'categories', 'izy_categories', nextCats);
            return nextCats;
          });
        }
        if (Array.isArray(dbPs.products_order) && dbPs.products_order.length > 0) {
          saveLS('izy_products_order', dbPs.products_order);
        }
        if (dbPs.product_flavor_limits && typeof dbPs.product_flavor_limits === 'object') {
          saveLS('izy_product_flavor_limits', dbPs.product_flavor_limits);
        }
        if (
          Array.isArray(dbPs.inactive_product_ids) ||
          (Array.isArray(dbPs.products_order) && dbPs.products_order.length > 0) ||
          (dbPs.product_flavor_limits && typeof dbPs.product_flavor_limits === 'object')
        ) {
          const inactiveSet = Array.isArray(dbPs.inactive_product_ids) ? new Set<string>(dbPs.inactive_product_ids) : null;
          if (Array.isArray(dbPs.inactive_product_ids)) {
            saveLS('izy_inactive_products', dbPs.inactive_product_ids);
          }
          const flavorMap = (dbPs.product_flavor_limits && typeof dbPs.product_flavor_limits === 'object')
            ? dbPs.product_flavor_limits
            : null;
          const orderIds = Array.isArray(dbPs.products_order) && dbPs.products_order.length > 0
            ? dbPs.products_order
            : loadLS<string[]>('izy_products_order', []);
          setProducts(prev => {
            const mapped = prev.map(p => {
              const fRule = flavorMap ? flavorMap[p.id] : undefined;
              return {
                ...p,
                ...(inactiveSet ? { active: !inactiveSet.has(p.id) } : {}),
                ...(fRule
                  ? {
                      flavorRequired: Boolean(fRule.flavorRequired),
                      flavorMin: fRule.flavorMin ?? null,
                      flavorMax: fRule.flavorMax ?? null,
                      defaultFlavors: Array.isArray(fRule.defaultFlavors) ? fRule.defaultFlavors : p.defaultFlavors,
                      pizzaSizes: Array.isArray(fRule.pizzaSizes) ? fRule.pizzaSizes : p.pizzaSizes,
                      ...(fRule.isPizzaFlavor !== undefined ? { isPizzaFlavor: Boolean(fRule.isPizzaFlavor) } : {}),
                      ...(fRule.isCombo !== undefined ? { isCombo: Boolean(fRule.isCombo) } : {}),
                    }
                  : {}),
              };
            });
            const nextProds = sortProducts(mapped, orderIds);
            persistSnapshot('catalog_snapshots', 'products', 'izy_products', nextProds);
            return nextProds;
          });
        }
      }
    }
    if (!cashErr && cashRegs) {
      serverLoadedRef.current.cashRegister = true;
      const openFlag = cashRegs.length > 0;
      const openedAt = openFlag ? ((cashRegs[0] as any)?.opened_at ?? null) : null;
      setIsCashRegisterOpen(openFlag);
      setOpenCashRegisterOpenedAt(openedAt);
      if (offlineFirstEnabled && tenantId) {
        void saveSnapshot('operational_snapshots', tenantId, 'cash_register_open', openFlag);
        void saveSnapshot('operational_snapshots', tenantId, 'cash_register_opened_at', openedAt);
      }
    }
  }, [sharedRefresh, user?.tenantId, offlineFirstEnabled, persistSnapshot]);

  const fetchSettings = useCallback((fresh = false) => {
    const timer = debounceTimersRef.current.settings;
    if (timer) { clearTimeout(timer); delete debounceTimersRef.current.settings; }
    if (activeRefreshRef.current !== sharedRefresh) return Promise.resolve();
    return sharedRefresh.run('settings', readSettings, fresh);
  }, [sharedRefresh, readSettings]);

  const fetchAll = useCallback(async (fresh = false) => {
    if (!user?.id) return;
    if (offlineFirstEnabled && typeof navigator !== 'undefined' && navigator.onLine === false) return;
    try {
      await Promise.all([
        fetchCategories(fresh),
        fetchProducts(fresh),
        fetchCustomers(fresh),
        fetchSuppliers(fresh),
        fetchOrders(fresh),
        fetchSales(fresh),
        fetchStockEntries(fresh),
        fetchCoupons(fresh),
        fetchNoteOptions(fresh),
        fetchSettings(fresh),
      ]);
    } catch (err) {
      console.warn('[StoreContext] fetchAll error:', err);
    }
  }, [
    user?.id,
    fetchCategories, fetchProducts, fetchCustomers, fetchSuppliers,
    fetchOrders, fetchSales, fetchStockEntries, fetchTables,
    fetchCoupons, fetchNoteOptions, fetchSettings
  ]);

  const refreshChangedEntities = useCallback((message: { tenantId?: string; entities?: string[] }) => {
    if (message.tenantId && message.tenantId !== user?.tenantId) return;
    const readers: Record<string, () => Promise<void>> = {
      categories: fetchCategories, products: fetchProducts, customers: fetchCustomers,
      suppliers: fetchSuppliers, sales: fetchSales, stockEntries: fetchStockEntries,
      tablesAndOrders: fetchTablesAndOrders, orders: fetchTablesAndOrders, tables: fetchTablesAndOrders,
      coupons: fetchCoupons, noteOptions: fetchNoteOptions, settings: fetchSettings,
    };
    // Older clients send no entity; reconcile fully for backwards compatibility.
    if (!Array.isArray(message.entities) || !message.entities.length) {
      debounceFetch('all', fetchAll, 300);
      return;
    }
    for (const entity of new Set(message.entities)) {
      const read = readers[entity];
      if (read) debounceFetch(entity, read, 300);
    }
  }, [user?.tenantId, fetchAll, debounceFetch, fetchCategories, fetchProducts, fetchCustomers, fetchSuppliers, fetchSales, fetchStockEntries, fetchTablesAndOrders, fetchCoupons, fetchNoteOptions, fetchSettings]);

  // Complete payloads update only their entity. In-flight reads are invalidated
  // before patching so a late snapshot cannot erase an incoming event.
  const applyLiveEntity = useCallback((entity: string, payload: any, map: (row: any) => any, set: React.Dispatch<React.SetStateAction<any[]>>, read: () => Promise<void>) => {
    const row = payload.eventType === 'DELETE' ? payload.old : payload.new;
    if (row?.tenant_id && row.tenant_id !== user?.tenantId) return;
    const required: Record<string, string[]> = {
      products: ['name', 'price', 'stock', 'type', 'unit'], categories: ['name'],
      customers: ['name', 'phone', 'address', 'credit_balance', 'loyalty_points'],
      suppliers: ['name', 'contact'], stockEntries: ['product_id', 'quantity', 'date'],
      coupons: ['code', 'type', 'value', 'active'], noteOptions: ['name', 'type', 'category_ids', 'active'],
    };
    if (!row?.id || (payload.eventType !== 'DELETE' && (!row.tenant_id || required[entity]?.some(field => !(field in row))))) {
      debounceFetch(entity, read, 300);
      return;
    }
    sharedRefresh.invalidate(entity);
    ++seqRef.current[entity];
    if (isPendingLocalChange(row.id)) { debounceFetch(entity, read, 300); return; }
    set(prev => {
      const next = payload.eventType === 'DELETE' ? prev.filter(r => r.id !== row.id)
        : [...prev.filter(r => r.id !== row.id), map(row)];
      const ordered = entity === 'categories' ? sortCategories(next, loadLS<string[]>('izy_categories_order', [])) : entity === 'products' ? sortProducts(next, loadLS<string[]>('izy_products_order', [])) : next;
      const lsKeys: Record<string, string> = { stockEntries: 'stock_entries', noteOptions: 'note_options' };
      saveLS(`izy_${lsKeys[entity] || entity}`, ordered);
      return ordered;
    });
  }, [sharedRefresh, user?.tenantId, isPendingLocalChange, debounceFetch]);

  // Initial data fetch & tenant-isolated IndexedDB hydration (Offline-First pilot only)
  const userId = user?.id;
  useEffect(() => {
    serverLoadedRef.current = {};
    setIsCashRegisterOpen(false);
    setOpenCashRegisterOpenedAt(null);
  }, [user?.tenantId]);

  useEffect(() => {
    if (!offlineFirstEnabled || !user?.tenantId) return;
    let cancelled = false;
    const tenantId = user.tenantId;

    void (async () => {
      try {
        const [
          snapCats, snapProds, snapCusts, snapSupps,
          snapOrders, snapTables, snapSales, snapStock,
          snapCoupons, snapNotes, snapSettings, snapPrintSettings, snapCashOpen, snapCashOpenedAt,
        ] = await Promise.all([
          loadSnapshot<ProductCategory[]>('catalog_snapshots', tenantId, 'categories'),
          loadSnapshot<Product[]>('catalog_snapshots', tenantId, 'products'),
          loadSnapshot<Customer[]>('catalog_snapshots', tenantId, 'customers'),
          loadSnapshot<Supplier[]>('catalog_snapshots', tenantId, 'suppliers'),
          loadSnapshot<Order[]>('operational_snapshots', tenantId, 'orders'),
          loadSnapshot<TableInfo[]>('operational_snapshots', tenantId, 'tables'),
          loadSnapshot<Sale[]>('operational_snapshots', tenantId, 'sales'),
          loadSnapshot<StockEntry[]>('catalog_snapshots', tenantId, 'stock_entries'),
          loadSnapshot<DiscountCoupon[]>('catalog_snapshots', tenantId, 'coupons'),
          loadSnapshot<ProductNoteOption[]>('catalog_snapshots', tenantId, 'note_options'),
          loadSnapshot<StoreSettings>('catalog_snapshots', tenantId, 'settings'),
          loadSnapshot<PrintSettings>('catalog_snapshots', tenantId, 'print_settings'),
          loadSnapshot<boolean>('operational_snapshots', tenantId, 'cash_register_open'),
          loadSnapshot<string | null>('operational_snapshots', tenantId, 'cash_register_opened_at'),
        ]);
        if (cancelled) return;
        const loadedAny = Boolean(snapCats || snapProds || snapTables || snapOrders);
        if (snapCats && !serverLoadedRef.current.categories) setCategories(snapCats);
        if (snapProds && !serverLoadedRef.current.products) setProducts(snapProds);
        if (snapCusts && !serverLoadedRef.current.customers) setCustomers(snapCusts);
        if (snapSupps && !serverLoadedRef.current.suppliers) setSuppliers(snapSupps);
        if (snapStock && !serverLoadedRef.current.stockEntries) setStockEntries(snapStock);
        if (snapCoupons && !serverLoadedRef.current.coupons) setCoupons(snapCoupons);
        if (snapNotes && !serverLoadedRef.current.noteOptions) setNoteOptions(snapNotes);
        if (snapSettings && !serverLoadedRef.current.settings) setSettings(snapSettings);
        if (snapPrintSettings && !serverLoadedRef.current.settings) setPrintSettings(snapPrintSettings);
        if (snapCashOpen !== null && !serverLoadedRef.current.cashRegister) setIsCashRegisterOpen(snapCashOpen);
        if (snapCashOpenedAt !== undefined && !serverLoadedRef.current.cashRegister) setOpenCashRegisterOpenedAt(snapCashOpenedAt);

        const pendingSales = syncOutbox ? syncOutbox.list().filter((e): e is Extract<typeof e, { entity: 'sale' }> => e.entity === 'sale') : [];
        if (snapSales && !serverLoadedRef.current.sales) {
          const existingIds = new Set(snapSales.map(s => s.orderId));
          const optimisticSales: Sale[] = pendingSales
            .filter(ps => !existingIds.has(ps.payload.order.id))
            .map(ps => ({
              id: ps.payload.saleId,
              orderId: ps.payload.order.id,
              total: ps.payload.order.total,
              paymentMethod: ps.payload.order.paymentMethod || 'dinheiro',
              customerId: ps.payload.order.customerId,
              date: ps.payload.completedAt,
              items: ps.payload.order.items,
              paymentSplits: ps.payload.order.paymentSplits,
            }));
          setSales([...optimisticSales, ...snapSales]);
        }
        if (snapOrders && !serverLoadedRef.current.orders) {
          let reconciled = orderOutbox ? reconcilePendingOrders(snapOrders, orderOutbox.list()) : snapOrders;
          if (pendingSales.length > 0) {
            const byId = new Map(pendingSales.map(ps => [ps.payload.order.id, ps.payload.completedAt]));
            reconciled = reconciled.map(o =>
              byId.has(o.id) ? { ...o, status: 'finalizado' as const, isLocked: false, heldAt: undefined, completedAt: byId.get(o.id) } : o
            );
          }
          ordersRef.current = reconciled;
          setOrders(reconciled);
        }
        if (snapTables && !serverLoadedRef.current.tables) {
          const soldOrderIds = new Set(pendingSales.map(ps => ps.payload.order.id));
          const normalizedTables = soldOrderIds.size > 0
            ? snapTables.map(t => (t.orderId && soldOrderIds.has(t.orderId)) ? { ...t, status: 'available' as const, orderId: undefined } : t)
            : snapTables;
          tablesRef.current = normalizedTables;
          setTables(normalizedTables);
        }
        if (loadedAny || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
          setLoading(false);
        }
      } catch (err) {
        console.warn('[StoreContext] IDB hydration error:', err);
      }
    })();

    return () => { cancelled = true; };
  }, [offlineFirstEnabled, user?.tenantId, orderOutbox, syncOutbox]);

  useEffect(() => {
    if (!userId) { setLoading(false); return; }
    let cancelled = false;

    async function initFetch() {
      await fetchAll();
      if (!cancelled) setLoading(false);
    }

    initFetch();
    return () => { cancelled = true; };
  }, [userId, fetchAll]);

  // Setup subscriptions with exponential backoff
  const setupRealtimeSubscriptions = useCallback(() => {
    if (!userId || subscriptionsStartingRef.current) return;
    subscriptionsStartingRef.current = true;

    if (channelRef.current) {
      supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }
    if (dbChannelRef.current) {
      supabase.removeChannel(dbChannelRef.current);
      dbChannelRef.current = null;
    }

    const tenantKey = user?.tenantId || (user as any)?.tenantSlug || tenantIdRef.current || 'default';

    // Broadcast channel
    const broadcastChannelName = `store-tenant-broadcast-${tenantKey}`;
    const broadcastChannel = supabase.channel(broadcastChannelName, {
      config: { broadcast: { ack: false, self: true } },
    })
      .on('broadcast', { event: 'store_update' }, (payload) => {
        if (payload?.payload?.senderId !== tabIdRef.current) {
          recordRealtimeEvent('broadcast');
          refreshChangedEntities(payload.payload || {});
        }
      })
      .subscribe((status) => {
        broadcastSubscribedRef.current = status === 'SUBSCRIBED';
        if (status === 'SUBSCRIBED') {
          retryDelayRef.current = 1000;
          fetchAll();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setRealtimeStatus('RECONNECTING');
          scheduleReconnect();
        }
      });

    channelRef.current = broadcastChannel;

    // Database postgres_changes channel
    // removeChannel is asynchronous; never reuse a still-subscribed channel
    // during reconnects, effect remounts or Fast Refresh. Broadcast stays shared.
    const dbChannelName = `store-tenant-db-${tenantKey}-${crypto.randomUUID()}`;
    const tenantFilter = user?.tenantId ? `tenant_id=eq.${user.tenantId}` : undefined;
    const dbChannel = supabase.channel(dbChannelName)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', ...(tenantFilter ? { filter: tenantFilter } : {}) }, () => {
        recordRealtimeEvent('orders');
        debounceFetch('orders', fetchTablesAndOrders, 300);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'store_tables', ...(tenantFilter ? { filter: tenantFilter } : {}) }, (payload) => {
        recordRealtimeEvent('store_tables');
        if (payload.eventType === 'DELETE') {
          const deletedNumber = payload.old?.number;
          if (deletedNumber) {
            clearPending(deletedNumber);
          }
        }
        debounceFetch('tables', fetchTablesAndOrders, 300);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products', ...(tenantFilter ? { filter: tenantFilter } : {}) }, (payload) => {
        recordRealtimeEvent('products');
        applyLiveEntity('products', payload, dbToProduct, setProducts, fetchProducts);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'categories', ...(tenantFilter ? { filter: tenantFilter } : {}) }, (payload) => {
        recordRealtimeEvent('categories');
        applyLiveEntity('categories', payload, dbToCategory, setCategories, fetchCategories);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'customers', ...(tenantFilter ? { filter: tenantFilter } : {}) }, (payload) => {
        recordRealtimeEvent('customers');
        applyLiveEntity('customers', payload, dbToCustomer, setCustomers, fetchCustomers);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'suppliers', ...(tenantFilter ? { filter: tenantFilter } : {}) }, (payload) => {
        recordRealtimeEvent('suppliers');
        applyLiveEntity('suppliers', payload, dbToSupplier, setSuppliers, fetchSuppliers);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'sales', ...(tenantFilter ? { filter: tenantFilter } : {}) }, () => {
        recordRealtimeEvent('sales');
        debounceFetch('sales', fetchSales, 300);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_entries', ...(tenantFilter ? { filter: tenantFilter } : {}) }, (payload) => {
        recordRealtimeEvent('stock_entries');
        applyLiveEntity('stockEntries', payload, dbToStockEntry, setStockEntries, fetchStockEntries);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'coupons', ...(tenantFilter ? { filter: tenantFilter } : {}) }, (payload) => {
        recordRealtimeEvent('coupons');
        applyLiveEntity('coupons', payload, dbToCoupon, setCoupons, fetchCoupons);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'product_note_options', ...(tenantFilter ? { filter: tenantFilter } : {}) }, (payload) => {
        recordRealtimeEvent('product_note_options');
        applyLiveEntity('noteOptions', payload, dbToNoteOption, setNoteOptions, fetchNoteOptions);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'store_settings' }, (payload) => {
        recordRealtimeEvent('store_settings');
        debounceFetch('settings', fetchSettings, 300);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cash_registers' }, () => {
        recordRealtimeEvent('cash_registers');
        debounceFetch('settings', fetchSettings, 300);
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setRealtimeStatus('SUBSCRIBED');
          void fetchAll();
          subscriptionsStartingRef.current = false;
          retryDelayRef.current = 1000;
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          subscriptionsStartingRef.current = false;
          setRealtimeStatus('RECONNECTING');
          scheduleReconnect();
        }
      });

    dbChannelRef.current = dbChannel;
  }, [
    userId, user?.tenantId, recordRealtimeEvent, debounceFetch, fetchAll,
    fetchOrders, fetchProducts, fetchCategories, fetchCustomers,
    fetchSuppliers, fetchSales, fetchStockEntries, fetchCoupons, fetchNoteOptions,
    fetchSettings, isPendingLocalChange, refreshChangedEntities, applyLiveEntity
  ]);

  const scheduleReconnect = useCallback(() => {
    if (reconnectTimerRef.current) return;
    const delay = retryDelayRef.current;
    retryDelayRef.current = Math.min(30000, delay >= 10000 ? 30000 : delay >= 5000 ? 10000 : delay >= 2000 ? 5000 : 2000);
    reconnectTimerRef.current = setTimeout(() => {
      reconnectTimerRef.current = null;
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
      if (dbChannelRef.current) {
        supabase.removeChannel(dbChannelRef.current);
        dbChannelRef.current = null;
      }
      subscriptionsStartingRef.current = false;
      setupRealtimeSubscriptions();
    }, delay);
  }, [setupRealtimeSubscriptions]);

  useEffect(() => {
    if (!userId) return;

    setupRealtimeSubscriptions();

    // Cross-Tab BroadcastChannel
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const bc = new BroadcastChannel('izyfood-realtime-cross-tab');
        bc.onmessage = (ev) => {
          if (ev.data && ev.data.senderId !== tabIdRef.current) {
            refreshChangedEntities(ev.data);
          }
        };
        broadcastRef.current = bc;
      } catch (e) {
        console.warn('[StoreContext] BroadcastChannel unsupported:', e);
      }
    }

    // Window Visibility & Online listeners
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void fetchAll(true);
        if (realtimeStatusRef.current !== 'SUBSCRIBED') {
          setupRealtimeSubscriptions();
        }
      }
    };
    const handleOnline = () => {
      void fetchAll(true);
      if (realtimeStatusRef.current !== 'SUBSCRIBED') {
        setupRealtimeSubscriptions();
      }
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key && e.key.startsWith('print_settings_') && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          setPrintSettings(prev => ({ ...prev, ...parsed }));
        } catch { }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);
    window.addEventListener('storage', handleStorage);

    // Reconferência periódica: corrige eventos de tempo real perdidos (ex.: mesa paga em outro aparelho).
    const silentSyncIntervalId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchTablesAndOrders();
      }
    }, 20000);

    // Low-frequency fallback repairs silently missed non-order events without
    // restoring a broad reload for every individual change.
    const reconciliationIntervalId = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) void fetchAll(true);
    }, 300000);

    return () => {
      clearInterval(reconciliationIntervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('storage', handleStorage);
      clearInterval(silentSyncIntervalId);
      Object.values(debounceTimersRef.current).forEach(clearTimeout);
      debounceTimersRef.current = {};
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (broadcastRef.current) {
        broadcastRef.current.close();
        broadcastRef.current = null;
      }
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
      if (dbChannelRef.current) {
        supabase.removeChannel(dbChannelRef.current);
        dbChannelRef.current = null;
      }
      subscriptionsStartingRef.current = false;
    };
  }, [userId, setupRealtimeSubscriptions, fetchAll, fetchTablesAndOrders, refreshChangedEntities]);

  const getCategoryById = useCallback((id: string) => categories.find(c => c.id === id), [categories]);

  // State refs for optimistic sync
  const productsRef = useRef(products);
  productsRef.current = products;
  const categoriesRef = useRef(categories);
  categoriesRef.current = categories;
  const customersRef = useRef(customers);
  customersRef.current = customers;
  const suppliersRef = useRef(suppliers);
  suppliersRef.current = suppliers;
  const salesRef = useRef(sales);
  salesRef.current = sales;
  const stockEntriesRef = useRef(stockEntries);
  stockEntriesRef.current = stockEntries;
  const tablesRef = useRef(tables);
  tablesRef.current = tables;
  const fetchTablesAndOrdersRef = useRef(fetchTablesAndOrders);
  fetchTablesAndOrdersRef.current = fetchTablesAndOrders;
  const couponsRef = useRef(coupons);
  couponsRef.current = coupons;
  const noteOptionsRef = useRef(noteOptions);
  noteOptionsRef.current = noteOptions;

  const setProductsWrapped: typeof setProducts = useCallback((updater) => {
    const prev = productsRef.current;
    let next = typeof updater === 'function' ? updater(prev) : updater;
    if (user?.tenantSlug === 'pastelao-junin') {
      next = next.map(p => {
        const formattedName = formatProductNameForTenant(p.name, p.categoryId, categoriesRef.current, user?.tenantSlug);
        return formattedName !== p.name ? { ...p, name: formattedName } : p;
      });
    }
    productsRef.current = next;
    setProducts(next);
    persistSnapshot('catalog_snapshots', 'products', 'izy_products', next);
    saveLS('izy_products_order', next.map(p => p.id));
    saveLS('izy_inactive_products', next.filter(p => p.active === false).map(p => p.id));
    const flavorLimitsMap: Record<string, { flavorRequired: boolean; flavorMin: number | null; flavorMax: number | null; defaultFlavors?: string[] }> = {};
    for (const p of next) {
      if (p.flavorRequired || p.flavorMin != null || p.flavorMax != null || (p.defaultFlavors && p.defaultFlavors.length > 0)) {
        flavorLimitsMap[p.id] = {
          flavorRequired: Boolean(p.flavorRequired),
          flavorMin: p.flavorMin ?? null,
          flavorMax: p.flavorMax ?? null,
          defaultFlavors: p.defaultFlavors && p.defaultFlavors.length > 0 ? p.defaultFlavors : undefined,
        };
      }
    }
    saveLS('izy_product_flavor_limits', flavorLimitsMap);
    syncProducts(prev, next, markPending, user?.tenantId).then(() => notifyCrossTabSync(['products', 'settings'])).catch(e => console.error('[syncProducts]', e));
  }, [notifyCrossTabSync, markPending, user?.tenantId, user?.tenantSlug, persistSnapshot]);

  const setCategoriesWrapped: typeof setCategories = useCallback((updater) => {
    const prev = categoriesRef.current;
    const next = typeof updater === 'function' ? updater(prev) : updater;
    categoriesRef.current = next;
    setCategories(next);
    persistSnapshot('catalog_snapshots', 'categories', 'izy_categories', next);
    saveLS('izy_categories_order', next.map(c => c.id));
    syncCategories(prev, next, markPending, user?.tenantId).then(() => notifyCrossTabSync(['categories', 'settings'])).catch(e => console.error('[syncCategories]', e));
  }, [notifyCrossTabSync, markPending, user?.tenantId, persistSnapshot]);

  const setCustomersWrapped: typeof setCustomers = useCallback((updater) => {
    const prev = customersRef.current;
    const next = typeof updater === 'function' ? updater(prev) : updater;
    customersRef.current = next;
    setCustomers(next);
    persistSnapshot('catalog_snapshots', 'customers', 'izy_customers', next);
    syncCustomers(prev, next, markPending).then(() => notifyCrossTabSync(['customers'])).catch(e => console.error('[syncCustomers]', e));
  }, [notifyCrossTabSync, markPending, persistSnapshot]);

  const setSuppliersWrapped: typeof setSuppliers = useCallback((updater) => {
    const prev = suppliersRef.current;
    const next = typeof updater === 'function' ? updater(prev) : updater;
    suppliersRef.current = next;
    setSuppliers(next);
    persistSnapshot('catalog_snapshots', 'suppliers', 'izy_suppliers', next);
    syncSuppliers(prev, next, markPending).then(() => notifyCrossTabSync(['suppliers'])).catch(e => console.error('[syncSuppliers]', e));
  }, [notifyCrossTabSync, markPending, persistSnapshot]);

  const drainOrderOutbox = useCallback((): Promise<void> => {
    if (!orderOutbox) return Promise.resolve();
    if (drainingRef.current) return drainingRef.current;
    const tenantId = user?.tenantId;
    const work = (async () => {
      for (;;) {
        const entry = orderOutbox.list()[0];
        if (!entry) break;
        entry.removedIds.forEach(id => allowItemRemoval(entry.order.id, id));
        try {
          await syncOrders(entry.base ? [entry.base] : [], [entry.order], markPending, clearPending, tenantId,
            (oldId) => {
              ordersRef.current = ordersRef.current.filter(o => o.id !== oldId);
            }, true);
          orderOutbox.acknowledge(entry);
          ++seqRef.current.orders;
          ++seqRef.current.tables;
          refreshOutboxMetrics();
        } catch (err) {
          if (offlineFirstEnabled && isPermanentConflictError(err)) {
            syncOutbox?.moveToDeadLetter({
              source: 'order',
              entityId: entry.order.id,
              reason: err instanceof Error ? err.message : String(err),
              payload: entry,
            });
            orderOutbox.acknowledge(entry);
            refreshOutboxMetrics();
            continue;
          }
          throw err;
        }
      }
      setLastSyncError(null);
      notifyCrossTabSync(['tablesAndOrders']);
      void fetchTablesAndOrders(true);
    })();
    drainingRef.current = work;
    void work.finally(() => { if (drainingRef.current === work) drainingRef.current = null; }).catch(() => undefined);
    return work;
  }, [orderOutbox, syncOutbox, offlineFirstEnabled, user?.tenantId, markPending, clearPending, notifyCrossTabSync, fetchTablesAndOrders, refreshOutboxMetrics]);

  const deductStock = useCallback(async (items: OrderItem[]) => {
    for (const item of items) {
      const qty = item.weight || item.quantity;
      const { data: prod } = await supabase.from('products').select('stock, control_stock').eq('id', item.productId).single();
      if (prod && prod.control_stock !== false) {
        await supabase.from('products').update({ stock: Math.max(0, Number(prod.stock) - qty) }).eq('id', item.productId);
      }
    }
  }, []);

  const syncCustomerLoyaltyAfterSale = useCallback(async (order: Order) => {
    if (!order.customerId) return;
    const { data: custData } = await supabase.from('customers').select('*').eq('tenant_id', user?.tenantId || '').eq('id', order.customerId).single();
    if (!custData) return;
    const eligibleCount = order.items.filter(item => {
      const product = productsRef.current.find(p => p.id === item.productId);
      if (!product || !product.loyaltyEligible) return false;
      if (product.type === 'weight') return item.weight && item.weight >= 0.3;
      return true;
    }).length;
    const pointsToSubtract = (order.loyaltyRedemptions || 0) * 10;
    const fiadoAmount = order.paymentSplits && order.paymentSplits.length > 0
      ? order.paymentSplits.filter(s => s.method === 'fiado').reduce((sum, s) => sum + s.amount, 0)
      : (order.paymentMethod === 'fiado' ? order.total : 0);
    await supabase.from('customers').update({
      credit_balance: Number(custData.credit_balance) + fiadoAmount,
      loyalty_points: Math.max(0, (custData.loyalty_points || 0) + eligibleCount - pointsToSubtract),
    }).eq('id', order.customerId);
  }, [user?.tenantId]);

  const drainSyncOutbox = useCallback((): Promise<void> => {
    if (!offlineFirstEnabled || !syncOutbox) return drainOrderOutbox();
    if (syncDrainingRef.current) return syncDrainingRef.current;

    const tenantId = user?.tenantId || tenantIdRef.current;
    const work = (async () => {
      setIsSyncingOutbox(true);
      let drainedAnySale = false;
      try {
        await drainOrderOutbox();

        for (;;) {
          const entry = syncOutbox.list()[0];
          if (!entry) break;
          try {
            if (entry.entity === 'audit_log') {
              const { error } = await supabase.rpc('log_audit_event', {
                p_action: entry.payload.action,
                p_entity_type: entry.payload.entityType,
                p_entity_id: entry.payload.entityId || null,
                p_details: (entry.payload.details || {}) as any,
              });
              if (error) throw error;
              syncOutbox.acknowledge(entry.id);
              refreshOutboxMetrics();
              continue;
            }

            if (entry.entity === 'print_order') {
              if (entry.payload.dispatched) {
                syncOutbox.acknowledge(entry.id);
                refreshOutboxMetrics();
                continue;
              }
              const [{ data: serverOrder, error: ordErr }, { data: jobs, error: jobsErr }] = await Promise.all([
                supabase.from('orders').select('items, status').eq('id', entry.payload.orderId).maybeSingle(),
                supabase.from('print_jobs' as any).select('payload').eq('kind', 'order').eq('payload->>id', entry.payload.orderId).limit(200),
              ]);
              if (ordErr) throw ordErr;
              if (jobsErr) throw jobsErr;

              const alreadyInPrintJobs = new Set<string>();
              let jobAlreadyExistsOnServer = false;
              for (const j of (jobs || []) as any[]) {
                if (j?.payload?.__offlineQueueId === entry.id) {
                  jobAlreadyExistsOnServer = true;
                }
                if (j?.payload?.__printIntent === 'reprint') continue;
                for (const it of (j?.payload?.items || []) as any[]) {
                  if (it?.id) alreadyInPrintJobs.add(it.id);
                }
              }

              const alreadyDispatchedLocally = new Set(
                entry.payload.itemIds.filter(id => syncOutbox.wasPrintItemDispatched(entry.payload.orderId, id)),
              );

              const itemsToPrint = selectOfflineItemsToPrint({
                queuedItems: entry.payload.orderSnapshot.items,
                orderStatus: (serverOrder as any)?.status ?? null,
                serverItems: Array.isArray((serverOrder as any)?.items) ? (serverOrder as any).items : null,
                alreadyInPrintJobs,
                alreadyDispatchedLocally,
                jobAlreadyExistsOnServer,
              });

              if (itemsToPrint.length > 0 && tenantId) {
                await insertPrintJob({
                  tenantId,
                  createdBy: entry.payload.createdBy ?? user?.id ?? null,
                  deviceLabel: entry.payload.deviceLabel ?? getDeviceLabel(),
                  kind: 'order',
                  payload: {
                    ...entry.payload.orderSnapshot,
                    items: itemsToPrint,
                    __printIntent: 'new',
                    __offlineQueueId: entry.id,
                  },
                  copies: 1,
                });
              }

              syncOutbox.markPrintItemsDispatched(entry.payload.orderId, entry.payload.itemIds);
              entry.payload.dispatched = true;
              syncOutbox.update(entry);
              syncOutbox.acknowledge(entry.id);
              refreshOutboxMetrics();
              continue;
            }

            if (entry.entity === 'sale') {
              const { saleId, order, completedAt, stepsDone } = entry.payload;
              const nextSteps = { ...stepsDone };

              if (!nextSteps.saleInserted) {
                const { data: existingOrder, error: checkErr } = await supabase
                  .from('orders')
                  .select('id')
                  .eq('id', order.id)
                  .maybeSingle();
                if (checkErr) throw checkErr;
                if (!existingOrder) {
                  const insertPayload: Record<string, any> = {
                    id: order.id,
                    opened_by: order.openedBy || null,
                    opened_by_name: order.openedByName || null,
                    items: order.items as any,
                    total: order.total,
                    order_type: order.orderType,
                    status: 'finalizado',
                    table_number: order.tableNumber || null,
                    customer_id: order.customerId || null,
                    customer_name: order.customerName || null,
                    customer_phone: order.customerPhone || null,
                    customer_address: order.customerAddress || null,
                    delivery_fee: order.deliveryFee || null,
                    delivery_status: (order.orderType === 'delivery' || order.orderType === 'retirada') ? 'finalizado' : (order.deliveryStatus || null),
                    order_source: order.orderSource || null,
                    motoboy_name: order.motoboyName || null,
                    payment_method: order.paymentMethod || null,
                    payment_splits: order.paymentSplits && order.paymentSplits.length > 0 ? order.paymentSplits as any : null,
                    discount: order.discount || null,
                    discount_type: order.discountType || null,
                    coupon_id: order.couponId || null,
                    loyalty_redemptions: order.loyaltyRedemptions || null,
                    completed_at: completedAt,
                    pickup_person: order.pickupPerson || null,
                    production_time: order.productionTime || null,
                    pickup_time: order.pickupTime || null,
                    pickup_notes: order.pickupNotes || null,
                    service_fee: order.serviceFee || null,
                    ...(tenantId ? { tenant_id: tenantId } : {}),
                  };
                  const { error: insOrdErr } = await supabase.from('orders').insert(insertPayload as any);
                  if (insOrdErr && (insOrdErr as any).code !== '23505') throw insOrdErr;
                }

                const { error: saleErr } = await supabase.from('sales').insert({
                  id: saleId,
                  order_id: order.id,
                  total: order.total,
                  payment_method: order.paymentMethod!,
                  customer_id: order.customerId || null,
                  items: order.items as any,
                  payment_splits: order.paymentSplits && order.paymentSplits.length > 0 ? order.paymentSplits as any : null,
                });
                if (saleErr && (saleErr as any).code !== '23505') throw saleErr;
                nextSteps.saleInserted = true;
                entry.payload.stepsDone = nextSteps;
                syncOutbox.update(entry);
              }

              if (!nextSteps.orderFinalized) {
                const orderUpdate: Record<string, any> = {
                  status: 'finalizado',
                  completed_at: completedAt,
                  held_at: null,
                  total: order.total,
                  payment_method: order.paymentMethod,
                  payment_splits: order.paymentSplits && order.paymentSplits.length > 0 ? order.paymentSplits as any : null,
                  discount: order.discount || null,
                  discount_type: order.discountType || null,
                  coupon_id: order.couponId || null,
                  customer_id: order.customerId || null,
                  loyalty_redemptions: order.loyaltyRedemptions || null,
                  service_fee: order.serviceFee || null,
                };
                if (order.orderType === 'delivery' || order.orderType === 'retirada') {
                  orderUpdate.delivery_status = 'finalizado';
                }
                await queueOrderWrite(order.id, async () => {
                  const { error } = await supabase.from('orders').update(orderUpdate as any).eq('id', order.id);
                  if (error) throw error;
                });
                nextSteps.orderFinalized = true;
                entry.payload.stepsDone = nextSteps;
                syncOutbox.update(entry);
              }

              if (!nextSteps.tableReleased && order.tableNumber != null) {
                const { error: relErr } = await supabase.rpc('release_table' as any, {
                  _number: order.tableNumber,
                  _order_id: order.id,
                } as any);
                if (relErr) throw relErr;
                nextSteps.tableReleased = true;
                entry.payload.stepsDone = nextSteps;
                syncOutbox.update(entry);
              }

              if (!nextSteps.stockDeducted) {
                await deductStock(order.items);
                nextSteps.stockDeducted = true;
                entry.payload.stepsDone = nextSteps;
                syncOutbox.update(entry);
              }

              if (!nextSteps.customerUpdated && order.customerId) {
                await syncCustomerLoyaltyAfterSale(order);
                nextSteps.customerUpdated = true;
                entry.payload.stepsDone = nextSteps;
                syncOutbox.update(entry);
              }

              syncOutbox.acknowledge(entry.id);
              drainedAnySale = true;
              refreshOutboxMetrics();
            }
          } catch (err) {
            entry.attempts = (entry.attempts || 0) + 1;
            entry.lastError = err instanceof Error ? err.message : String(err);
            syncOutbox.update(entry);
            if (isPermanentConflictError(err)) {
              const deadSource = entry.entity === 'sale'
                ? 'sale'
                : entry.entity === 'print_order'
                  ? 'print_order'
                  : 'audit_log';
              const deadEntityId = entry.entity === 'sale'
                ? entry.payload.order.id
                : entry.entity === 'print_order'
                  ? entry.payload.orderId
                  : (entry.payload.entityId || entry.id);
              syncOutbox.moveToDeadLetter({
                source: deadSource,
                entityId: deadEntityId,
                reason: entry.lastError,
                payload: entry.payload,
              });
              syncOutbox.acknowledge(entry.id);
              refreshOutboxMetrics();
              continue;
            }
            refreshOutboxMetrics();
            throw err;
          }
        }

        backoffAttemptRef.current = 0;
        setLastSyncError(null);
        if (drainedAnySale) {
          notifyCrossTabSync(['tablesAndOrders', 'sales', 'products', 'customers']);
          void fetchTablesAndOrders(true);
          void fetchSales(true);
        }
      } finally {
        setIsSyncingOutbox(false);
        refreshOutboxMetrics();
      }
    })();

    syncDrainingRef.current = work;
    void work.finally(() => {
      if (syncDrainingRef.current === work) syncDrainingRef.current = null;
    }).catch(() => undefined);
    return work;
  }, [offlineFirstEnabled, syncOutbox, drainOrderOutbox, user?.tenantId, refreshOutboxMetrics, deductStock, syncCustomerLoyaltyAfterSale, notifyCrossTabSync, fetchTablesAndOrders, fetchSales]);

  const syncNow = useCallback(async () => {
    if (offlineFirstEnabled) {
      await drainSyncOutbox();
      return;
    }
    await drainOrderOutbox();
  }, [offlineFirstEnabled, drainSyncOutbox, drainOrderOutbox]);

  useEffect(() => {
    if (!orderOutbox || offlineFirstEnabled) return;
    const retry = () => {
      if (!navigator.onLine || !orderOutbox.list().length) return;
      void drainOrderOutbox().catch(() => setLastSyncError('Itens salvos neste aparelho. Aguardando conexão para atualizar a mesa nos outros dispositivos.'));
    };
    retry();
    const timer = window.setInterval(retry, 10000);
    window.addEventListener('online', retry);
    return () => { window.clearInterval(timer); window.removeEventListener('online', retry); };
  }, [orderOutbox, offlineFirstEnabled, drainOrderOutbox]);

  useEffect(() => {
    if (!offlineFirstEnabled) return;
    const clearBackoff = () => {
      if (backoffTimerRef.current != null) {
        window.clearTimeout(backoffTimerRef.current);
        backoffTimerRef.current = null;
      }
    };
    const attemptDrain = () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const hasPending = (orderOutbox?.list().length ?? 0) + (syncOutbox?.list().length ?? 0) > 0;
      if (!hasPending) {
        backoffAttemptRef.current = 0;
        return;
      }
      void drainSyncOutbox().catch(() => {
        setLastSyncError(OFFLINE_ITEMS_PRESERVED_MESSAGE);
        clearBackoff();
        const delay = computeBackoffDelayMs(backoffAttemptRef.current++);
        backoffTimerRef.current = window.setTimeout(attemptDrain, delay);
      });
    };

    const onOnline = () => {
      backoffAttemptRef.current = 0;
      clearBackoff();
      attemptDrain();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') attemptDrain();
    };

    attemptDrain();
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearBackoff();
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [offlineFirstEnabled, orderOutbox, syncOutbox, drainSyncOutbox, realtimeStatus]);

  const setOrdersWrapped: typeof setOrders = useCallback((updater) => {
    const prev = ordersRef.current;
    const next = typeof updater === 'function' ? updater(prev) : updater;
    if (orderOutbox) {
      try {
        for (const o of next) {
          const base = prev.find(p => p.id === o.id);
          if (JSON.stringify(base) !== JSON.stringify(o)) {
            const removedIds = consumeItemRemovals(o.id);
            try { orderOutbox.enqueue(o, base, removedIds); }
            catch (error) { removedIds.forEach(id => allowItemRemoval(o.id, id)); throw error; }
          }
        }
        for (const o of prev.filter(o => !next.some(n => n.id === o.id))) orderOutbox.discard(o.id);
      } catch (error) {
        setLastSyncError('Não foi possível salvar neste aparelho. Não feche a mesa; verifique o armazenamento.');
        throw error;
      }
    }
    ordersRef.current = next;
    setOrders(next);
    persistSnapshot('operational_snapshots', 'orders', 'izy_orders', next);
    refreshOutboxMetrics();
    setLastSyncError(null);
    if (orderOutbox) {
      void syncOrders(prev, prev.filter(o => next.some(n => n.id === o.id)), markPending, clearPending, user?.tenantId)
        .catch(e => console.error('[syncOrders delete]', e));
      void drainOrderOutbox().catch(() => {
        setLastSyncError(
          offlineFirstEnabled
            ? OFFLINE_ITEMS_PRESERVED_MESSAGE
            : 'Itens salvos neste aparelho. Aguardando conexão para atualizar a mesa nos outros dispositivos.',
        );
      });
      return;
    }
    const onRemap = (oldId: string, newId: string) => {
      // O pedido duplicado foi absorvido pelo pedido que já estava aberto na mesa.
      console.warn(`[syncOrders] Pedido ${oldId} juntado ao pedido aberto ${newId} da mesma mesa.`);
      ordersRef.current = ordersRef.current.filter(o => o.id !== oldId);
      setOrders(ordersRef.current);
      saveLS('izy_orders', ordersRef.current);
      fetchTablesAndOrders(true);
    };
    syncOrders(prev, next, markPending, clearPending, user?.tenantId, onRemap)
      .then(() => notifyCrossTabSync(['tablesAndOrders']))
      .catch(e => {
        console.error('[syncOrders]', e);
        setLastSyncError('Não foi possível sincronizar o pedido. Verifique a conexão e tente novamente.');
      });
  }, [notifyCrossTabSync, markPending, clearPending, user?.tenantId, fetchTablesAndOrders, orderOutbox, drainOrderOutbox, persistSnapshot, refreshOutboxMetrics, offlineFirstEnabled]);

  const confirmOrderSaved = useCallback(async (order: Order) => {
    if (!orderOutbox) return;
    setOrdersWrapped(prev => prev.some(o => o.id === order.id)
      ? prev.map(o => o.id === order.id ? order : o) : [order, ...prev]);
    try {
      await withTimeout(drainOrderOutbox(), 15000);
      if (orderOutbox.list().some(e => e.order.id === order.id)) throw new Error('Salvamento pendente');
      const { data, error } = await withTimeout(supabase.from('orders').select('items,status,table_number').eq('id', order.id).eq('tenant_id', user?.tenantId ?? '').maybeSingle(), 15000);
      if (error || !data || isTerminalStatus(data.status) || data.table_number !== order.tableNumber || order.items.some(i => !(data.items as any[])?.some(s => s.id === i.id && Number(s.quantity) === i.quantity && Number(s.subtotal) === i.subtotal))) {
        throw new Error('Pedido não confirmado na mesa');
      }
    } catch (err) {
      if (offlineFirstEnabled) {
        const offlineErr = new Error(OFFLINE_ITEMS_PRESERVED_MESSAGE);
        (offlineErr as any).isNetworkOffline = isNetworkLikeError(err) || !navigator.onLine;
        (offlineErr as any).cause = err;
        throw offlineErr;
      }
      throw new Error('Itens preservados neste aparelho. A comanda não foi enviada; aguarde a conexão e tente enviar novamente.');
    }
  }, [orderOutbox, offlineFirstEnabled, setOrdersWrapped, drainOrderOutbox, user?.tenantId]);

  const setSalesWrapped: typeof setSales = useCallback((updater) => {
    const prev = salesRef.current;
    const next = typeof updater === 'function' ? updater(prev) : updater;
    salesRef.current = next;
    setSales(next);
    persistSnapshot('operational_snapshots', 'sales', 'izy_sales', next);
    syncSales(prev, next).then(() => notifyCrossTabSync(['sales'])).catch(e => console.error('[syncSales]', e));
  }, [notifyCrossTabSync, persistSnapshot]);

  const setStockEntriesWrapped: typeof setStockEntries = useCallback((updater) => {
    const prev = stockEntriesRef.current;
    const next = typeof updater === 'function' ? updater(prev) : updater;
    stockEntriesRef.current = next;
    setStockEntries(next);
    persistSnapshot('catalog_snapshots', 'stock_entries', 'izy_stock_entries', next);
    syncStockEntries(prev, next).then(() => notifyCrossTabSync(['stockEntries'])).catch(e => console.error('[syncStockEntries]', e));
  }, [notifyCrossTabSync, persistSnapshot]);

  const setTablesWrapped: typeof setTables = useCallback((updater) => {
    const prev = tablesRef.current;
    const next = typeof updater === 'function' ? updater(prev) : updater;
    tablesRef.current = next;
    setTables(next);
    persistSnapshot('operational_snapshots', 'tables', 'izy_tables', next);
    syncTables(prev, next, markPending, user?.tenantId).then(() => notifyCrossTabSync(['tablesAndOrders'])).catch(e => console.error('[syncTables]', e));
  }, [notifyCrossTabSync, markPending, user?.tenantId, persistSnapshot]);

  const setCouponsWrapped: typeof setCoupons = useCallback((updater) => {
    const prev = couponsRef.current;
    const next = typeof updater === 'function' ? updater(prev) : updater;
    couponsRef.current = next;
    setCoupons(next);
    persistSnapshot('catalog_snapshots', 'coupons', 'izy_coupons', next);
    syncCoupons(prev, next, markPending).then(() => notifyCrossTabSync(['coupons'])).catch(e => console.error('[syncCoupons]', e));
  }, [notifyCrossTabSync, markPending, persistSnapshot]);

  const setNoteOptionsWrapped: typeof setNoteOptions = useCallback((updater) => {
    const prev = noteOptionsRef.current;
    const next = typeof updater === 'function' ? updater(prev) : updater;
    noteOptionsRef.current = next;
    setNoteOptions(next);
    persistSnapshot('catalog_snapshots', 'note_options', 'izy_note_options', next);
    syncNoteOptions(prev, next, markPending).then(() => notifyCrossTabSync(['noteOptions'])).catch(e => console.error('[syncNoteOptions]', e));
  }, [notifyCrossTabSync, markPending, persistSnapshot]);

  const updateTableCount = useCallback(async (count: number) => {
    const validCount = Math.max(5, count);
    setSettings(prev => ({ ...prev, tableCount: validCount }));
    const tenantId = user?.tenantId || tenantIdRef.current;
    const scoped = (q: any) => (tenantId ? q.eq('tenant_id', tenantId) : q);
    const currentTables = await scoped(supabase.from('store_tables').select('number, status')).order('number');
    if (currentTables.error) throw currentTables.error;
    const currentData: { number: number; status: string }[] = currentTables.data || [];
    const currentNumbers = currentData.map(t => t.number);
    const maxNumber = currentNumbers.length > 0 ? Math.max(...currentNumbers) : 0;

    if (validCount > currentNumbers.length) {
      const newTables = Array.from({ length: validCount - currentNumbers.length }, (_, i) => ({
        number: maxNumber + i + 1,
        status: 'available' as const,
        ...(tenantId ? { tenant_id: tenantId } : {}),
      }));
      const { error } = await supabase.from('store_tables').insert(newTables as any);
      if (error) throw error;
    } else if (validCount < currentNumbers.length) {
      const occupiedNumbers = new Set(currentData.filter(t => t.status === 'occupied').map(t => t.number));
      const availableToDelete = currentNumbers
        .filter(num => !occupiedNumbers.has(num))
        .sort((a, b) => b - a);
      const deleteCount = Math.min(availableToDelete.length, currentNumbers.length - validCount);
      const toDelete = availableToDelete.slice(0, deleteCount);
      if (toDelete.length > 0) {
        toDelete.forEach(num => clearPending(num));
        const { error } = await scoped(supabase.from('store_tables').delete().in('number', toDelete));
        if (error) throw error;
      }
    }
    const { data: tbls, error: tblsError } = await scoped(supabase.from('store_tables').select('*')).order('number');
    if (tblsError) throw tblsError;
    const uniqueTbls = [];
    const seen = new Set();
    for (const t of (tbls || [])) {
      if (!seen.has(t.number) && t.number <= validCount) {
        seen.add(t.number);
        uniqueTbls.push(t);
      }
    }
    const mappedTables = uniqueTbls.map(dbToTable);
    setTables(mappedTables);
    saveLS('izy_tables', mappedTables);
    notifyCrossTabSync(['tablesAndOrders']);
  }, [notifyCrossTabSync, clearPending, user?.tenantId]);

  const occupyTable = useCallback(async (tableNumber: number, orderId: string) => {
    markPending(tableNumber);
    markPending(orderId);
    setTables(prev => {
      const next = prev.map(t => t.number === tableNumber ? { ...t, status: 'occupied' as const, orderId } : t);
      persistSnapshot('operational_snapshots', 'tables', 'izy_tables', next);
      return next;
    });
    try {
      const tenantId = user?.tenantId || tenantIdRef.current;
      const item: any = { number: tableNumber, status: 'occupied', order_id: orderId };
      if (tenantId) item.tenant_id = tenantId;
      await supabase.from('store_tables').upsert(
        item,
        { onConflict: 'number,tenant_id' }
      );
    } catch (err) {
      console.error('[occupyTable] DB upsert error:', err);
    }
    notifyCrossTabSync(['tablesAndOrders']);
  }, [notifyCrossTabSync, markPending, user?.tenantId]);

  /**
   * Libera a mesa. Com `orderId`, só libera se a mesa ainda pertence a esse pedido —
   * nunca solta a mesa que outro atendente já abriu com outro pedido.
   */
  const freeTable = useCallback(async (tableNumber: number, orderId?: string) => {
    clearPending(tableNumber);
    setTables(prev => {
      const next = prev.map(t => (t.number === tableNumber && (!orderId || !t.orderId || t.orderId === orderId))
        ? { ...t, status: 'available' as const, orderId: undefined } : t);
      persistSnapshot('operational_snapshots', 'tables', 'izy_tables', next);
      return next;
    });
    try {
      if (orderId) {
        const { data, error } = await supabase.rpc('release_table' as any, { _number: tableNumber, _order_id: orderId } as any);
        if (error) throw error;
        if (data === false) fetchTablesAndOrdersRef.current?.(true);
      } else {
        const tenantId = user?.tenantId || tenantIdRef.current;
        const item: any = { number: tableNumber, status: 'available', order_id: null };
        if (tenantId) item.tenant_id = tenantId;
        await supabase.from('store_tables').upsert(item, { onConflict: 'number,tenant_id' });
        // O banco recusa liberar mesa com pedido aberto: confere o estado real.
        fetchTablesAndOrdersRef.current?.(true);
      }
    } catch (err) {
      console.error('[freeTable] DB error:', err);
    }
    notifyCrossTabSync(['tablesAndOrders']);
  }, [notifyCrossTabSync, clearPending, user?.tenantId]);

  /** Muda o pedido de mesa numa única operação no banco (sem janela para outro aparelho). */
  const moveOrderTable = useCallback(async (orderId: string, toTable: number) => {
    const { error } = await supabase.rpc('move_order_table' as any, { _order_id: orderId, _to: toTable } as any);
    if (error) throw error;
    ordersRef.current = ordersRef.current.map(o => o.id === orderId ? { ...o, orderType: 'mesa' as const, tableNumber: toTable } : o);
    setOrders(ordersRef.current);
    saveLS('izy_orders', ordersRef.current);
    tablesRef.current = tablesRef.current.map(t => {
      if (t.orderId === orderId && t.number !== toTable) return { ...t, status: 'available' as const, orderId: undefined };
      if (t.number === toTable) return { ...t, status: 'occupied' as const, orderId };
      return t;
    });
    setTables(tablesRef.current);
    saveLS('izy_tables', tablesRef.current);
    notifyCrossTabSync(['tablesAndOrders']);
  }, [notifyCrossTabSync]);

  /** Transfere itens (todos ou parte) para outra mesa numa única operação no banco. */
  const transferOrderItems = useCallback(async (fromOrderId: string, toTable: number, items: { id: string; qty: number }[] | null, createIfMissing: boolean) => {
    const { data, error } = await supabase.rpc('transfer_order_items' as any, {
      _from_order: fromOrderId, _to_table: toTable, _items: items, _create_if_missing: createIfMissing,
    } as any);
    if (error) throw error;
    await fetchTablesAndOrdersRef.current?.(true);
    notifyCrossTabSync(['tablesAndOrders']);
    const r = (data || {}) as any;
    return { destOrderId: String(r.dest_order || ''), sourceClosed: !!r.source_closed };
  }, [notifyCrossTabSync]);

  const completeSale = useCallback(async (order: Order) => {
    markPending(order.id);
    if (order.tableNumber != null) markPending(order.tableNumber);

    const enqueueOfflineSale = () => {
      if (!syncOutbox) throw new Error('SyncOutbox indisponível');
      const completedAt = new Date().toISOString();
      const entry = syncOutbox.enqueueSale(order, completedAt);
      const finalizedOrder: Order = {
        ...order,
        status: 'finalizado',
        isLocked: false,
        heldAt: undefined,
        completedAt,
      };
      const hasOrder = ordersRef.current.some(o => o.id === order.id);
      const nextOrders = hasOrder
        ? ordersRef.current.map(o => o.id === order.id ? finalizedOrder : o)
        : [finalizedOrder, ...ordersRef.current];
      ordersRef.current = nextOrders;
      setOrders(nextOrders);
      persistSnapshot('operational_snapshots', 'orders', 'izy_orders', nextOrders);

      if (order.tableNumber != null) {
        const nextTables = tablesRef.current.map(t =>
          t.number === order.tableNumber && (!t.orderId || t.orderId === order.id)
            ? { ...t, status: 'available' as const, orderId: undefined }
            : t
        );
        tablesRef.current = nextTables;
        setTables(nextTables);
        persistSnapshot('operational_snapshots', 'tables', 'izy_tables', nextTables);
      }

      if (!salesRef.current.some(s => s.orderId === order.id)) {
        const optimisticSale: Sale = {
          id: entry.payload.saleId,
          orderId: order.id,
          total: order.total,
          paymentMethod: order.paymentMethod!,
          customerId: order.customerId,
          date: completedAt,
          items: order.items,
          paymentSplits: order.paymentSplits,
        };
        const nextSales = [optimisticSale, ...salesRef.current];
        salesRef.current = nextSales;
        setSales(nextSales);
        persistSnapshot('operational_snapshots', 'sales', 'izy_sales', nextSales);
      }

      clearPending(order.id);
      if (order.tableNumber != null) clearPending(order.tableNumber);
      refreshOutboxMetrics();
      notifyCrossTabSync(['tablesAndOrders', 'sales']);
      toast.info('Venda salva localmente (modo offline). Será sincronizada automaticamente.');
    };

    if (offlineFirstEnabled && syncOutbox && typeof navigator !== 'undefined' && navigator.onLine === false) {
      enqueueOfflineSale();
      return;
    }

    // 1) Registra a venda (base dos totais do caixa por forma de pagamento).
    let saleError: unknown = null;
    try {
      const res = await supabase.from('sales').insert({
        order_id: order.id,
        total: order.total,
        payment_method: order.paymentMethod!,
        customer_id: order.customerId || null,
        items: order.items as any,
        payment_splits: order.paymentSplits && order.paymentSplits.length > 0 ? order.paymentSplits as any : null,
      });
      saleError = res.error;
    } catch (err) {
      saleError = err;
    }
    if (saleError) {
      if (offlineFirstEnabled && syncOutbox && isNetworkLikeError(saleError)) {
        enqueueOfflineSale();
        return;
      }
      console.error('[completeSale] sale insert error:', saleError);
      clearPending(order.id);
      if (order.tableNumber != null) clearPending(order.tableNumber);
      setLastSyncError('Não foi possível registrar o pagamento no caixa. Verifique a conexão e tente novamente.');
      throw saleError;
    }

    // 2) Finaliza o pedido ANTES de liberar a mesa, para que a reconciliação
    // não volte a ocupar a mesa por causa de um pedido ainda aberto.
    const completedAt = new Date().toISOString();
    const orderUpdate: Record<string, any> = {
      status: 'finalizado',
      completed_at: completedAt,
      held_at: null,
      total: order.total,
      payment_method: order.paymentMethod,
      payment_splits: order.paymentSplits && order.paymentSplits.length > 0 ? order.paymentSplits as any : null,
      discount: order.discount || null,
      discount_type: order.discountType || null,
      coupon_id: order.couponId || null,
      customer_id: order.customerId || null,
      loyalty_redemptions: order.loyaltyRedemptions || null,
      service_fee: order.serviceFee || null,
    };
    if (order.orderType === 'delivery' || order.orderType === 'retirada') {
      orderUpdate.delivery_status = 'finalizado';
    }
    let orderError: unknown = null;
    try {
      await queueOrderWrite(order.id, async () => {
        const { error } = await supabase.from('orders').update(orderUpdate as any).eq('id', order.id);
        if (error) throw error;
      });
    } catch (err) {
      orderError = err;
    }
    if (orderError) {
      console.error('[completeSale] order finalize error:', orderError);
      clearPending(order.id);
      if (order.tableNumber != null) clearPending(order.tableNumber);
      setLastSyncError('Pagamento registrado, mas não foi possível finalizar o pedido. Tente novamente.');
      throw orderError;
    }

    // 3) Estado local do pedido: finalizado e desbloqueado, para que nenhum
    // salvamento posterior regrave o pedido como aberto.
    const finalizedOrder: Order = {
      ...order,
      status: 'finalizado',
      isLocked: false,
      heldAt: undefined,
      completedAt,
    };
    ordersRef.current = ordersRef.current.map(o => o.id === order.id ? finalizedOrder : o);
    setOrders(ordersRef.current);
    persistSnapshot('operational_snapshots', 'orders', 'izy_orders', ordersRef.current);

    // 4) Libera a mesa (somente se ela ainda pertence a este pedido).
    if (order.tableNumber != null) {
      await freeTable(order.tableNumber, order.id);
    }

    await deductStock(order.items);

    await syncCustomerLoyaltyAfterSale(order);

    clearPending(order.id);
    notifyCrossTabSync(['tablesAndOrders', 'sales', 'products', 'customers']);
  }, [deductStock, syncCustomerLoyaltyAfterSale, freeTable, markPending, clearPending, notifyCrossTabSync, offlineFirstEnabled, syncOutbox, persistSnapshot, refreshOutboxMetrics]);


  return (
    <StoreContext.Provider value={{
      products, setProducts: setProductsWrapped, categories, setCategories: setCategoriesWrapped,
      orders, setOrders: setOrdersWrapped, confirmOrderSaved, customers, setCustomers: setCustomersWrapped,
      tables, setTables: setTablesWrapped, suppliers, setSuppliers: setSuppliersWrapped,
      sales, setSales: setSalesWrapped, stockEntries, setStockEntries: setStockEntriesWrapped,
      coupons, setCoupons: setCouponsWrapped, noteOptions, setNoteOptions: setNoteOptionsWrapped,
      settings, setSettings,
      printSettings, setPrintSettings,
      occupyTable, freeTable, moveOrderTable, transferOrderItems,
      completeSale, deductStock, getCategoryById, updateTableCount, isCashRegisterOpen, openCashRegisterOpenedAt, loading,
      realtimeStatus, lastRealtimeEventTime, realtimeEventCounts, lastSyncError, fetchAll,
      offlineFirstEnabled, isOnline, pendingSyncCount, deadLetterCount, isSyncingOutbox, pendingOrderIds, pendingPrintItemIds, enqueueOfflinePrintOrder, markPrintItemsDispatched, syncNow,
    }}>
      {children}
    </StoreContext.Provider>
  );
}

export const useStore = () => {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be inside StoreProvider');
  return ctx;
};

// ============ Sync helpers ============

async function syncProducts(prev: Product[], next: Product[], markPending: (id: string) => void, tenantId?: string) {
  const added = next.filter(n => !prev.find(p => p.id === n.id));
  const removed = prev.filter(p => !next.find(n => n.id === p.id));
  const orderChanged = prev.map(p => p.id).join(',') !== next.map(p => p.id).join(',');
  const updated = next.filter(n => {
    const p = prev.find(pp => pp.id === n.id);
    return p && JSON.stringify(p) !== JSON.stringify(n);
  });
  const activeChanged = prev.filter(p => p.active === false).map(p => p.id).sort().join(',') !==
    next.filter(p => p.active === false).map(p => p.id).sort().join(',');
  const flavorChanged = JSON.stringify(prev.map(p => [p.id, !!p.flavorRequired, p.flavorMin ?? null, p.flavorMax ?? null, p.defaultFlavors || [], p.pizzaSizes || [], p.isPizzaFlavor ?? null, !!p.isCombo])) !==
    JSON.stringify(next.map(p => [p.id, !!p.flavorRequired, p.flavorMin ?? null, p.flavorMax ?? null, p.defaultFlavors || [], p.pizzaSizes || [], p.isPizzaFlavor ?? null, !!p.isCombo]));

  for (const p of added) {
    markPending(p.id);
    const item: any = {
      id: p.id, name: p.name, description: p.description || null, price: p.price,
      category_id: p.categoryId || null, type: p.type, unit: p.unit, stock: p.stock, image: p.image || null,
      loyalty_eligible: p.loyaltyEligible, control_stock: p.controlStock,
      search_code: p.searchCode || null, cost_price: p.costPrice ?? null, min_stock: p.minStock ?? 0,
      service_fee_exempt: p.serviceFeeExempt ?? false, print_sector: p.printSector || null,
      active: p.active !== false,
      order_index: p.orderIndex ?? next.indexOf(p),
      flavor_required: p.flavorRequired ?? false,
      flavor_min: p.flavorMin ?? null,
      flavor_max: p.flavorMax ?? null,
      pizza_sizes: p.pizzaSizes ?? null,
      is_pizza_flavor: p.isPizzaFlavor ?? null,
      is_combo: p.isCombo ?? false,
    };
    if (tenantId) item.tenant_id = tenantId;
    const { error } = await supabase.from('products').insert(item);
    if (error) {
      delete item.active;
      delete item.order_index;
      delete item.flavor_required;
      delete item.flavor_min;
      delete item.flavor_max;
      delete item.pizza_sizes;
      delete item.is_pizza_flavor;
      delete item.is_combo;
      const { error: errRetry } = await supabase.from('products').insert(item);
      if (errRetry) {
        console.warn('Product insert with tenant_id failed, fallback without tenant_id:', errRetry.message);
        delete item.tenant_id;
        const { error: err2 } = await supabase.from('products').insert(item);
        if (err2) console.error('Error inserting product into Supabase:', err2);
      }
    }
  }
  for (const p of updated) {
    markPending(p.id);
    const updatePayload: any = {
      name: p.name, description: p.description || null, price: p.price,
      category_id: p.categoryId || null, type: p.type, unit: p.unit, stock: p.stock, image: p.image || null,
      loyalty_eligible: p.loyaltyEligible, control_stock: p.controlStock,
      search_code: p.searchCode || null, cost_price: p.costPrice ?? null, min_stock: p.minStock ?? 0,
      service_fee_exempt: p.serviceFeeExempt ?? false, print_sector: p.printSector || null,
      active: p.active !== false,
      order_index: p.orderIndex ?? next.indexOf(p),
      flavor_required: p.flavorRequired ?? false,
      flavor_min: p.flavorMin ?? null,
      flavor_max: p.flavorMax ?? null,
      pizza_sizes: p.pizzaSizes ?? null,
      is_pizza_flavor: p.isPizzaFlavor ?? null,
      is_combo: p.isCombo ?? false,
    };
    const { error } = await supabase.from('products').update(updatePayload).eq('id', p.id);
    if (error) {
      delete updatePayload.active;
      delete updatePayload.order_index;
      delete updatePayload.flavor_required;
      delete updatePayload.flavor_min;
      delete updatePayload.flavor_max;
      delete updatePayload.pizza_sizes;
      delete updatePayload.is_pizza_flavor;
      delete updatePayload.is_combo;
      const { error: err2 } = await supabase.from('products').update(updatePayload).eq('id', p.id);
      if (err2) console.error('Error updating product in Supabase:', err2);
    }
  }
  if ((activeChanged || orderChanged || flavorChanged) && tenantId) {
    const flavorLimitsMap: Record<string, { flavorRequired: boolean; flavorMin: number | null; flavorMax: number | null; defaultFlavors?: string[]; pizzaSizes?: any[]; isPizzaFlavor?: boolean; isCombo?: boolean }> = {};
    for (const p of next) {
      if (p.flavorRequired || p.flavorMin != null || p.flavorMax != null || (p.defaultFlavors && p.defaultFlavors.length > 0) || (p.pizzaSizes && p.pizzaSizes.length > 0) || p.isPizzaFlavor !== undefined || p.isCombo) {
        flavorLimitsMap[p.id] = {
          flavorRequired: Boolean(p.flavorRequired),
          flavorMin: p.flavorMin ?? null,
          flavorMax: p.flavorMax ?? null,
          defaultFlavors: p.defaultFlavors && p.defaultFlavors.length > 0 ? p.defaultFlavors : undefined,
          pizzaSizes: p.pizzaSizes && p.pizzaSizes.length > 0 ? p.pizzaSizes : undefined,
          ...(p.isPizzaFlavor !== undefined ? { isPizzaFlavor: Boolean(p.isPizzaFlavor) } : {}),
          ...(p.isCombo ? { isCombo: true } : {}),
        };
      }
    }
    saveLS('izy_product_flavor_limits', flavorLimitsMap);
    try {
      const { data: st } = await supabase
        .from('store_settings')
        .select('id, print_settings')
        .eq('tenant_id', tenantId)
        .maybeSingle();
      if (st) {
        const ps = (st.print_settings && typeof st.print_settings === 'object' ? { ...st.print_settings } : {}) as any;
        ps.inactive_product_ids = next.filter(p => p.active === false).map(p => p.id);
        ps.products_order = next.map(p => p.id);
        ps.product_flavor_limits = flavorLimitsMap;
        await supabase.from('store_settings').update({ print_settings: ps }).eq('id', st.id);
      }
    } catch (e) {
      console.warn('[syncProducts] Falha ao persistir metadados de produtos em store_settings:', e);
    }
  }
  for (const p of removed) {
    markPending(p.id);
    const { error } = await supabase.from('products').delete().eq('id', p.id);
    if (error) console.error('Error deleting product from Supabase:', error);
  }
}

async function syncCategories(prev: ProductCategory[], next: ProductCategory[], markPending: (id: string) => void, tenantId?: string) {
  const added = next.filter(n => !prev.find(p => p.id === n.id));
  const removed = prev.filter(p => !next.find(n => n.id === p.id));
  const orderChanged = prev.map(c => c.id).join(',') !== next.map(c => c.id).join(',');
  const pizzaCfgChanged = JSON.stringify(prev.map(c => [c.id, c.isPizzaCategory, c.pizzaSizes || []])) !==
    JSON.stringify(next.map(c => [c.id, c.isPizzaCategory, c.pizzaSizes || []]));
  const updated = next.filter(n => {
    const p = prev.find(pp => pp.id === n.id);
    return p && (p.name !== n.name || p.printSector !== n.printSector || p.orderIndex !== n.orderIndex || p.flavorRequired !== n.flavorRequired || p.flavorMin !== n.flavorMin || p.flavorMax !== n.flavorMax || p.isPizzaCategory !== n.isPizzaCategory || JSON.stringify(p.pizzaSizes) !== JSON.stringify(n.pizzaSizes));
  });

  for (const c of added) {
    markPending(c.id);
    const item: any = {
      id: c.id,
      name: c.name,
      print_sector: c.printSector || null,
      order_index: c.orderIndex ?? next.indexOf(c),
      flavor_required: c.flavorRequired ?? false, flavor_min: c.flavorMin ?? null, flavor_max: c.flavorMax ?? null,
      is_pizza_category: c.isPizzaCategory ?? false,
      pizza_sizes: c.pizzaSizes ?? null,
    };
    if (tenantId) item.tenant_id = tenantId;
    const { error } = await supabase.from('categories').insert(item);
    if (error) {
      console.warn('Initial category insert failed, retrying without order_index / pizza_sizes / tenant_id:', error.message);
      delete item.order_index;
      delete item.is_pizza_category;
      delete item.pizza_sizes;
      const { error: err2 } = await supabase.from('categories').insert(item);
      if (err2) {
        delete item.tenant_id;
        await supabase.from('categories').insert({ id: c.id, name: c.name });
      }
    }
  }

  for (const c of updated) {
    markPending(c.id);
    const updateItem: any = {
      name: c.name,
      print_sector: c.printSector || null,
      order_index: c.orderIndex ?? next.indexOf(c),
      flavor_required: c.flavorRequired ?? false, flavor_min: c.flavorMin ?? null, flavor_max: c.flavorMax ?? null,
      is_pizza_category: c.isPizzaCategory ?? false,
      pizza_sizes: c.pizzaSizes ?? null,
    };
    const { error } = await supabase.from('categories').update(updateItem).eq('id', c.id);
    if (error) {
      delete updateItem.order_index;
      delete updateItem.is_pizza_category;
      delete updateItem.pizza_sizes;
      await supabase.from('categories').update(updateItem).eq('id', c.id);
    }
  }

  // Se a ordem ou configuração de pizza das categorias mudou
  if (orderChanged || pizzaCfgChanged) {
    if (orderChanged) {
      for (let i = 0; i < next.length; i++) {
        const c = next[i];
        markPending(c.id);
        supabase.from('categories').update({ order_index: i } as any).eq('id', c.id).then(({ error }) => {
          if (error) {
            // Ignora se coluna ainda não existir
          }
        });
      }
    }

    const catPizzaMap: Record<string, { isPizzaCategory?: boolean; pizzaSizes?: any[] }> = {};
    for (const c of next) {
      if (c.isPizzaCategory !== undefined || (c.pizzaSizes && c.pizzaSizes.length > 0)) {
        catPizzaMap[c.id] = {
          isPizzaCategory: c.isPizzaCategory,
          pizzaSizes: c.pizzaSizes,
        };
      }
    }
    saveLS('izy_category_pizza_configs', catPizzaMap);

    if (tenantId) {
      try {
        const { data: st } = await supabase
          .from('store_settings')
          .select('id, print_settings')
          .eq('tenant_id', tenantId)
          .maybeSingle();

        if (st) {
          const ps = (st.print_settings && typeof st.print_settings === 'object' ? { ...st.print_settings } : {}) as any;
          ps.categories_order = next.map(c => c.id);
          ps.category_pizza_configs = catPizzaMap;
          await supabase.from('store_settings').update({ print_settings: ps }).eq('id', st.id);
        }
      } catch (e) {
        console.warn('[syncCategories] Falha ao persistir metadados de categorias em store_settings:', e);
      }
    }
  }

  for (const c of removed) {
    markPending(c.id);
    const { error } = await supabase.from('categories').delete().eq('id', c.id);
    if (error) console.error('Error deleting category in Supabase:', error);
  }
}

async function syncCustomers(prev: Customer[], next: Customer[], markPending: (id: string) => void) {
  const added = next.filter(n => !prev.find(p => p.id === n.id));
  const removed = prev.filter(p => !next.find(n => n.id === p.id));
  const updated = next.filter(n => { const p = prev.find(pp => pp.id === n.id); return p && JSON.stringify(p) !== JSON.stringify(n); });

  for (const c of added) { markPending(c.id); await supabase.from('customers').insert({ id: c.id, name: c.name, phone: c.phone, address: c.address, notes: c.notes, credit_balance: c.creditBalance, loyalty_points: c.loyaltyPoints }); }
  for (const c of updated) { markPending(c.id); await supabase.from('customers').update({ name: c.name, phone: c.phone, address: c.address, notes: c.notes, credit_balance: c.creditBalance, loyalty_points: c.loyaltyPoints }).eq('id', c.id); }
  for (const c of removed) { markPending(c.id); await supabase.from('customers').delete().eq('id', c.id); }
}

async function syncSuppliers(prev: Supplier[], next: Supplier[], markPending: (id: string) => void) {
  const added = next.filter(n => !prev.find(p => p.id === n.id));
  const removed = prev.filter(p => !next.find(n => n.id === p.id));
  const updated = next.filter(n => { const p = prev.find(pp => pp.id === n.id); return p && JSON.stringify(p) !== JSON.stringify(n); });

  for (const s of added) { markPending(s.id); await supabase.from('suppliers').insert({ id: s.id, name: s.name, contact: s.contact }); }
  for (const s of updated) { markPending(s.id); await supabase.from('suppliers').update({ name: s.name, contact: s.contact }).eq('id', s.id); }
  for (const s of removed) { markPending(s.id); await supabase.from('suppliers').delete().eq('id', s.id); }
}

const orderWriteChains = new Map<string, Promise<void>>();

function queueOrderWrite(orderId: string, write: () => Promise<void>) {
  const previous = orderWriteChains.get(orderId) || Promise.resolve();
  const current = previous.catch(() => undefined).then(write);
  orderWriteChains.set(orderId, current);
  return current.finally(() => {
    if (orderWriteChains.get(orderId) === current) orderWriteChains.delete(orderId);
  });
}

async function syncOrders(prev: Order[], next: Order[], markPending: (id: string | number) => void, clearPending: (id: string | number) => void, tenantId?: string, onRemap?: (oldId: string, newId: string) => void, durable = false) {
  const added = next.filter(n => !prev.find(p => p.id === n.id));
  const removed = prev.filter(p => !next.find(n => n.id === p.id));
  const updated = next.filter(n => { const p = prev.find(pp => pp.id === n.id); return p && JSON.stringify(p) !== JSON.stringify(n); });

  for (const o of removed) {
    const explicit = consumeOrderDelete(o.id);
    markPending(o.id);
    if (o.tableNumber) markPending(o.tableNumber);
    try {
      await queueOrderWrite(o.id, async () => {
        if (!explicit) {
          // Pedido com itens/valor gravado só sai por exclusão explícita do usuário.
          const { data: server } = await supabase.from('orders').select('items,total,status').eq('id', o.id).maybeSingle();
          if (!canDeleteOrder(server as any, false)) {
            console.warn(`[syncOrders] Exclusão bloqueada do pedido ${o.id}: ainda tem itens/valor no banco.`);
            logAudit({ action: 'blocked_delete', entityType: 'order', entityId: o.id, details: { mesa: o.tableNumber ?? null, itens: ((server as any)?.items || []).length, total: Number((server as any)?.total) || 0 } });
            return;
          }
        }
        const { error } = await supabase.from('orders').delete().eq('id', o.id);
        if (error) throw error;
      });
      clearPending(o.id);
    } catch (err) {
      console.error('[syncOrders] DB delete error:', err);
    }
  }

  const toUpsert = [...added, ...updated];
  for (const o of toUpsert) {
    // Capture synchronously before awaiting queueOrderWrite so an earlier in-flight write
    // cannot steal explicit removals queued by a subsequent user action.
    const explicitRemovedIds = consumeItemRemovals(o.id);
    let removalsRestored = false;
    const restoreRemovals = () => {
      if (removalsRestored || explicitRemovedIds.length === 0) return;
      removalsRestored = true;
      explicitRemovedIds.forEach(id => allowItemRemoval(o.id, id));
    };

    markPending(o.id);
    if (o.tableNumber) markPending(o.tableNumber);
    try {
      // O bloqueio da mesa é persistido no status: 'segurado' = bloqueado.
      const lockAware = o.orderType === 'mesa' && o.status !== 'cancelado' && o.status !== 'finalizado' && o.status !== 'concluido';
      const persistedStatus = lockAware
        ? (o.isLocked ? 'segurado' : (o.status === 'segurado' ? 'aberto' : o.status))
        : o.status;
      const persistedHeldAt = persistedStatus === 'segurado'
        ? (o.heldAt || new Date().toISOString())
        : (lockAware ? null : o.heldAt || null);

      const orderPayload: any = {
        id: o.id, opened_by: o.openedBy || null, opened_by_name: o.openedByName || null,
        items: o.items as any, total: o.total, order_type: o.orderType, status: persistedStatus,
        table_number: o.tableNumber || null, customer_id: o.customerId || null,
        customer_name: o.customerName || null, customer_phone: o.customerPhone || null,
        customer_address: o.customerAddress || null, delivery_fee: o.deliveryFee || null,
        delivery_status: o.deliveryStatus || null, order_source: o.orderSource || null,
        motoboy_name: o.motoboyName || null, payment_method: o.paymentMethod || null,
        payment_splits: o.paymentSplits as any || null, discount: o.discount || null,
        discount_type: o.discountType || null, coupon_id: o.couponId || null,
        loyalty_redemptions: o.loyaltyRedemptions || null, held_at: persistedHeldAt,
        completed_at: o.completedAt || null,
        pickup_person: o.pickupPerson || null, production_time: o.productionTime || null,
        pickup_time: o.pickupTime || null, pickup_notes: o.pickupNotes || null,
        service_fee: o.serviceFee || null,
      };
      if (tenantId) orderPayload.tenant_id = tenantId;

      if (!tenantId) throw new Error(`Pedido ${o.id} sem identificação da loja`);
      let skipped = false;
      let remappedTo: string | null = null;
      let confirmedTableNumber = o.tableNumber;
      await queueOrderWrite(o.id, async () => {
        // Uma vez impresso, sempre impresso: não deixa cópia antiga rebaixar `printed`.
        // Se a leitura falhar (sinal fraco), nunca grava "às cegas": tenta de novo e, se não der, desiste.
        let current: any = null;
        let readError: any = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          const r = await supabase.from('orders').select('items,status,table_number').eq('id', o.id).abortSignal(AbortSignal.timeout(15000)).maybeSingle();
          readError = r.error;
          current = r.data;
          if (!readError) break;
          await new Promise(res => setTimeout(res, 400 * (attempt + 1)));
        }
        if (readError) throw readError;
        if (durable && current?.table_number) confirmedTableNumber = current.table_number;
        // Pedido já finalizado/cancelado no banco nunca é reaberto por uma tela antiga.
        if (current && isTerminalStatus((current as any).status) && !isTerminalStatus(persistedStatus)) {
          if (durable) throw new Error('A mesa foi encerrada em outro aparelho. Os itens pendentes precisam ser conferidos.');
          skipped = true;
          return;
        }
        const removedIds = explicitRemovedIds;
        if (current && Array.isArray((current as any).items) && Array.isArray(orderPayload.items)) {
          const prevOrder = prev.find(p => p.id === o.id);
          orderPayload.items = mergeOrderItems(orderPayload.items, prevOrder?.items as any, (current as any).items);
          orderPayload.items = mergePrintedFlags(orderPayload.items, (current as any).items);
          if (durable) {
            orderPayload.items = overlayPendingOrder({ ...o, items: current.items }, {
              order: o, base: prevOrder, removedIds, revision: '',
            }).items;
          }
          if (orderPayload.items.length !== (o.items || []).length) {
            orderPayload.total = orderPayload.items.reduce((s: number, i: any) => s + (Number(i.subtotal) || 0), 0);
          }
        }
        if (Array.isArray(orderPayload.items) && removedIds.length > 0) {
          orderPayload.items = filterExplicitlyRemovedItems(orderPayload.items, removedIds);
          orderPayload.total = orderPayload.items.reduce((s: number, i: any) => s + (Number(i.subtotal) || 0), 0);
        }
        let error: any = null;
        const saveExisting = async () => {
          // Pedido já existe: metadados por update e itens por junção atômica no banco,
          // para um aparelho desatualizado nunca apagar itens que não viu.
          const { items: _i, total: _t, ...meta } = orderPayload;
          if (durable) {
            const base = prev.find(p => p.id === o.id);
            // Replay must not undo another device's table move, lock or attribution.
            if (base?.tableNumber === o.tableNumber) delete meta.table_number;
            if (base?.status === o.status && base?.isLocked === o.isLocked) {
              delete meta.status;
              delete meta.held_at;
            }
            if (base?.openedBy === o.openedBy) delete meta.opened_by;
            if (base?.openedByName === o.openedByName) delete meta.opened_by_name;
          }
          const itemsToSave = filterExplicitlyRemovedItems(durable ? orderPayload.items : o.items, removedIds);
          const r1 = await supabase.from('orders').update(meta).eq('id', o.id).abortSignal(AbortSignal.timeout(15000));
          let e: any = r1.error;
          if (!e) {
            const r2 = await supabase.rpc('save_order_items' as any, { _order_id: o.id, _items: itemsToSave as any, _removed_ids: removedIds } as any).abortSignal(AbortSignal.timeout(15000));
            e = r2.error;
          }
          // Falhou: a remoção pedida pelo usuário continua valendo na próxima tentativa.
          if (e) restoreRemovals();
          return e;
        };
        if (current && Array.isArray(o.items)) {
          error = await saveExisting();
        } else {
          // Pedido novo: só insere. Se outro aparelho já criou com o mesmo id, junta os itens em vez de sobrescrever.
          error = (await supabase.from('orders').insert(orderPayload).abortSignal(AbortSignal.timeout(15000))).error;
          if (error && (error as any).code === '23505' && String((error as any).message || '').includes('orders_pkey')) {
            error = await saveExisting();
          }
        }
        if (error && (error as any).code === '23505' && o.orderType === 'mesa' && o.tableNumber) {
          // Outro aparelho já abriu esta mesa: junta os itens no pedido existente em vez de criar outro.
          const { data: existing } = await supabase.from('orders')
            .select('id,items,total')
            .eq('tenant_id', tenantId)
            .eq('order_type', 'mesa')
            .eq('table_number', Number(o.tableNumber))
            .in('status', ['aberto', 'segurado'])
            .neq('id', o.id)
            .maybeSingle();
          if (!existing) throw error;
          const mergedItems = absorbDuplicateOrderItems((existing as any).items as any[], filterExplicitlyRemovedItems(orderPayload.items as any[], removedIds));
          const mergedTotal = mergedItems.reduce((s: number, i: any) => s + (Number(i.subtotal) || 0), 0);
          const { error: mergeErr } = await supabase.from('orders')
            .update({ items: mergedItems as any, total: mergedTotal })
            .eq('id', (existing as any).id);
          if (mergeErr) throw mergeErr;
          remappedTo = (existing as any).id;
          logAudit({ action: 'duplicate_merged', entityType: 'order', entityId: (existing as any).id, details: { mesa: Number(o.tableNumber), pedido_recusado: o.id, itens_juntados: mergedItems.length - (((existing as any).items as any[])?.length || 0) } });
          return;
        }
        if (error) throw error;
      });
      if (skipped) {
        clearPending(o.id);
        if (o.tableNumber) clearPending(o.tableNumber);
        continue;
      }
      if (remappedTo) {
        clearPending(o.id);
        if (o.tableNumber) clearPending(o.tableNumber);
        onRemap?.(o.id, remappedTo);
        continue;
      }

      if (o.orderType === 'mesa' && o.tableNumber && o.status !== 'cancelado' && o.status !== 'concluido' && o.status !== 'finalizado' && persistedStatus !== 'finalizado') {
        const tablePayload: any = { number: Number(confirmedTableNumber), status: 'occupied', order_id: o.id };
        if (tenantId) tablePayload.tenant_id = tenantId;

        const { error: tableError } = await supabase.from('store_tables').upsert(
          tablePayload,
          { onConflict: 'number,tenant_id' }
        ).abortSignal(AbortSignal.timeout(15000));
        if (tableError) throw tableError;
      }
      clearPending(o.id);
      if (o.tableNumber) clearPending(o.tableNumber);
    } catch (err) {
      restoreRemovals();
      console.error('[syncOrders] DB upsert error:', err);
      if (!durable) {
        clearPending(o.id);
        if (o.tableNumber) clearPending(o.tableNumber);
      }
      throw err;
    }
  }
}

async function syncSales(prev: Sale[], next: Sale[]) {
  const added = next.filter(n => !prev.find(p => p.id === n.id));
  for (const s of added) {
    await supabase.from('sales').insert({
      id: s.id, order_id: s.orderId, total: s.total, payment_method: s.paymentMethod,
      customer_id: s.customerId || null, items: s.items as any,
    });
  }
}

async function syncStockEntries(prev: StockEntry[], next: StockEntry[]) {
  const added = next.filter(n => !prev.find(p => p.id === n.id));
  const removed = prev.filter(p => !next.find(n => n.id === p.id));
  for (const s of added) await supabase.from('stock_entries').insert({ id: s.id, product_id: s.productId, quantity: s.quantity, supplier_id: s.supplierId || null });
  for (const s of removed) await supabase.from('stock_entries').delete().eq('id', s.id);
}

async function syncTables(prev: TableInfo[], next: TableInfo[], markPending: (id: number) => void, tenantId?: string) {
  const updated = next.filter(n => {
    const p = prev.find(pp => pp.number === n.number);
    if (!p) return false;
    return JSON.stringify(p) !== JSON.stringify(n);
  });
  for (const t of updated) {
    markPending(t.number);
    const tablePayload: any = {
      number: t.number,
      status: t.status,
      order_id: t.status === 'occupied' ? t.orderId || null : null,
    };
    if (tenantId) tablePayload.tenant_id = tenantId;

    const { error } = await supabase.from('store_tables').upsert(tablePayload, { onConflict: 'number,tenant_id' });
    if (error) throw error;
  }
}

async function syncCoupons(prev: DiscountCoupon[], next: DiscountCoupon[], markPending: (id: string) => void) {
  const added = next.filter(n => !prev.find(p => p.id === n.id));
  const removed = prev.filter(p => !next.find(n => n.id === p.id));
  const updated = next.filter(n => { const p = prev.find(pp => pp.id === n.id); return p && JSON.stringify(p) !== JSON.stringify(n); });

  for (const c of added) { markPending(c.id); await supabase.from('coupons').insert({ id: c.id, code: c.code, type: c.type, value: c.value, active: c.active, min_order: c.minOrder || null, expires_at: c.expiresAt || null }); }
  for (const c of updated) { markPending(c.id); await supabase.from('coupons').update({ code: c.code, type: c.type, value: c.value, active: c.active, min_order: c.minOrder || null, expires_at: c.expiresAt || null }).eq('id', c.id); }
  for (const c of removed) { markPending(c.id); await supabase.from('coupons').delete().eq('id', c.id); }
}

async function syncNoteOptions(prev: ProductNoteOption[], next: ProductNoteOption[], markPending: (id: string) => void) {
  const added = next.filter(n => !prev.find(p => p.id === n.id));
  const removed = prev.filter(p => !next.find(n => n.id === p.id));
  const updated = next.filter(n => { const p = prev.find(pp => pp.id === n.id); return p && JSON.stringify(p) !== JSON.stringify(n); });

  for (const o of added) { markPending(o.id); await supabase.from('product_note_options').insert({ id: o.id, name: o.name, type: o.type, price: o.price, category_ids: o.categoryIds, active: o.active, classification: o.classification || 'additional' }); }
  for (const o of updated) { markPending(o.id); await supabase.from('product_note_options').update({ name: o.name, type: o.type, price: o.price, category_ids: o.categoryIds, active: o.active, classification: o.classification || 'additional' }).eq('id', o.id); }
  for (const o of removed) { markPending(o.id); await supabase.from('product_note_options').delete().eq('id', o.id); }
}
