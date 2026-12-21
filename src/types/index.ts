export type ProductType = 'unit' | 'weight';

export interface CategoryPizzaSize {
  id: string;
  name: string;
  maxFlavors: number;
}

export interface PizzaSizeConfig {
  id: string;
  name: string;
  maxFlavors: number;
  price: number;
  active: boolean;
}

export interface ProductCategory {
  id: string;
  name: string;
  printSector?: string;
  orderIndex?: number;
  flavorRequired?: boolean;
  flavorMin?: number | null;
  flavorMax?: number | null;
  defaultFlavors?: string[];
  isPizzaCategory?: boolean;
  pizzaSizes?: CategoryPizzaSize[];
}
export type OrderType = 'balcao' | 'mesa' | 'delivery' | 'retirada';
export type OrderStatus = 'aberto' | 'segurado' | 'finalizado' | 'cancelado' | 'pronto' | 'concluido';
export type DeliveryStatus = 'pendente' | 'pronto' | 'finalizado';
export type PaymentMethod = 'pix' | 'cartao' | 'fiado' | 'dinheiro';
export type OrderSource = 'ifood' | 'aiqfome' | 'whatsapp' | 'instagram' | 'telefone' | 'loja' | 'outro';
export type UserRole = 'admin' | 'atendente' | 'motoboy';

export interface Product {
  id: string;
  name: string;
  description?: string;
  price: number;
  categoryId: string;
  type: ProductType;
  unit: string;
  stock: number;
  image?: string;
  loyaltyEligible: boolean;
  controlStock: boolean;
  supplierId?: string;
  searchCode?: string;
  costPrice?: number;
  minStock?: number;
  serviceFeeExempt?: boolean;
  /** null/undefined = herda da categoria; 'none' = não imprime */
  printSector?: string;
  active?: boolean;
  orderIndex?: number;
  flavorRequired?: boolean;
  flavorMin?: number | null;
  flavorMax?: number | null;
  defaultFlavors?: string[];
  pizzaSizes?: PizzaSizeConfig[];
  /** Sinaliza que o item pode ser escolhido como sabor na montagem de pizzas/combos (padrão true em categorias pizza/calzone, exceto combos). */
  isPizzaFlavor?: boolean;
  /** Sinaliza que o item é um combo (ex: Combo Pizza + Refri), não aparecendo como sabor dentro de outro item. */
  isCombo?: boolean;
}

export interface ProductNoteOption {
  id: string;
  name: string;
  type: 'note' | 'complement';
  price: number;
  categoryIds: string[];
  active: boolean;
  /** 'both' = offered as flavor and as additional; 'border' = crust/border option; selections snapshot the group used. */
  classification?: 'flavor' | 'additional' | 'both' | 'border';
}

export interface SelectedComplement {
  name: string;
  price: number;
  quantity: number;
  classification?: 'flavor' | 'additional' | 'border';
}

export interface OrderItem {
  id: string;
  productId: string;
  name: string;
  price: number;
  quantity: number;
  weight?: number;
  subtotal: number;
  addedBy?: string;
  addedByName?: string;
  notes?: string;
  selectedNotes?: string[];
  otherNotes?: string;
  selectedComplements?: SelectedComplement[];
  printed?: boolean;
}

export interface Order {
  id: string;
  openedBy?: string;
  openedByName?: string;
  items: OrderItem[];
  total: number;
  orderType: OrderType;
  status: OrderStatus;
  tableNumber?: number;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  deliveryFee?: number;
  deliveryStatus?: DeliveryStatus;
  orderSource?: OrderSource;
  motoboyName?: string;
  paymentMethod?: PaymentMethod;
  paymentSplits?: PaymentSplit[];
  discount?: number;
  discountType?: 'percentage' | 'fixed';
  couponId?: string;
  createdAt: string;
  heldAt?: string;
  completedAt?: string;
  loyaltyRedemptions?: number;
  pickupPerson?: string;
  productionTime?: string;
  pickupTime?: string;
  pickupNotes?: string;
  serviceFee?: number;
  isLocked?: boolean;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address: string;
  notes: string;
  creditBalance: number;
  loyaltyPoints: number;
}

export interface TableInfo {
  number: number;
  status: 'available' | 'occupied';
  orderId?: string;
}

export interface Supplier {
  id: string;
  name: string;
  contact: string;
}

export interface StockEntry {
  id: string;
  productId: string;
  quantity: number;
  supplierId: string;
  date: string;
}

export interface Sale {
  id: string;
  orderId: string;
  total: number;
  paymentMethod: PaymentMethod;
  customerId?: string;
  date: string;
  items: OrderItem[];
  paymentSplits?: PaymentSplit[];
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  pin: string;
}

export interface PaidItemAllocation {
  itemId: string;
  quantity: number;    // units paid in this split (for weight items, 1 = whole item)
  amount: number;      // item subtotal covered in this split (excluding serviceFee)
  name?: string;       // item name snapshot
  serviceFee?: number; // proportional service fee covered in this split (if any)
}

export interface PaymentSplit {
  id?: string;
  method: PaymentMethod;
  amount: number;
  notes?: string;
  paidItems?: PaidItemAllocation[];
}

export interface DiscountCoupon {
  id: string;
  code: string;
  type: 'percentage' | 'fixed';
  value: number;
  active: boolean;
  minOrder?: number;
  expiresAt?: string;
}

export interface StoreSettings {
  tableCount: number;
  serviceFeePercentage?: number;
}

export interface CashRegister {
  id: string;
  openedBy: string;
  openedAt: string;
  closedAt?: string;
  initialAmount: number;
  totalCash: number;
  totalPix: number;
  totalCard: number;
  totalFiado: number;
  totalSales: number;
  notes: string;
}
