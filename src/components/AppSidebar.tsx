import {
  ShoppingCart, Grid3X3, ClipboardList, Users, Package, BarChart3, UtensilsCrossed, Settings, DollarSign, LogOut, User as UserIcon, Home as HomeIcon, Shield, Menu, Sun, Moon, Layers, Ticket
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { NavLink } from '@/components/NavLink';
import { useAuth } from '@/contexts/AuthContext';
import { useAttendantPermissions } from '@/hooks/use-attendant-permissions';
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarMenu,
  SidebarMenuButton, SidebarMenuItem, SidebarFooter, useSidebar, SidebarTrigger
} from '@/components/ui/sidebar';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator
} from '@/components/ui/dropdown-menu';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { useTenantNavigate } from '@/hooks/use-tenant-navigate';
import { cn } from '@/lib/utils';
import {
  type TenantUnitType,
  fetchTenantUnitType,
  getTenantUnitLabel,
  normalizeTenantUnitType,
} from '@/lib/tenant-unit';
import { isVouchersEnabledForContext } from '@/lib/voucher-feature';
import { LinkedStoreSwitcher } from '@/components/LinkedStoreSwitcher';
import { PlatformCredit } from '@/components/PlatformCredit';

import type { AttendantPermissions } from '@/hooks/use-attendant-permissions';

type PermissionKey = keyof AttendantPermissions;

interface NavItem {
  title: string;
  path: string;
  icon: React.ElementType;
  adminOnly: boolean;
  permissionKey?: PermissionKey;
  vouchersOnly?: boolean;
}

const navItems: NavItem[] = [
  { title: 'Início', path: '', icon: HomeIcon, adminOnly: false },
  { title: 'Mesas', path: '/mesas', icon: Grid3X3, adminOnly: true, permissionKey: 'manage_tables' },
  { title: 'Balcão', path: '/balcao', icon: ShoppingCart, adminOnly: true, permissionKey: 'use_counter' },
  { title: 'Fichas', path: '/fichas', icon: Ticket, adminOnly: false, vouchersOnly: true },
  { title: 'Pedidos', path: '/pedidos', icon: ClipboardList, adminOnly: true, permissionKey: 'view_orders_history' },
  { title: 'Caixa', path: '/caixa', icon: DollarSign, adminOnly: true, permissionKey: 'view_cash_register' },
  { title: 'Clientes', path: '/clientes', icon: Users, adminOnly: true, permissionKey: 'manage_customers' },
  { title: 'Categorias', path: '/categorias', icon: Layers, adminOnly: true, permissionKey: 'manage_categories' },
  { title: 'Produtos', path: '/produtos', icon: UtensilsCrossed, adminOnly: true, permissionKey: 'manage_products' },
  { title: 'Estoque', path: '/estoque', icon: Package, adminOnly: true, permissionKey: 'manage_stock' },
  { title: 'Relatórios', path: '/relatorios', icon: BarChart3, adminOnly: true, permissionKey: 'view_reports' },
  { title: 'Configurações', path: '/configuracoes', icon: Settings, adminOnly: true },
];

export function AppSidebar() {
  const { state, isMobile, setOpenMobile } = useSidebar();
  const collapsed = !isMobile && state === 'collapsed';
  const { user, isAdmin, logout } = useAuth();
  const { permissions } = useAttendantPermissions();
  const navigate = useTenantNavigate();
  const [tenantLogo, setTenantLogo] = useState<string | null>(null);
  const [tenantName, setTenantName] = useState<string>('');
  const [tenantUnitType, setTenantUnitType] = useState<TenantUnitType | null>(user?.tenantUnitType ?? null);

  const { slug: routeSlug } = useParams<{ slug?: string }>();
  const slug = routeSlug || user?.tenantSlug || '';
  const initials = user?.name ? user.name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2) : '?';

  useEffect(() => {
    if (!user?.tenantId) return;
    const tenantId = user.tenantId;
    supabase.from('tenants').select('logo, name').eq('id', tenantId).single().then(({ data }) => {
      if (data) {
        setTenantLogo(data.logo);
        setTenantName(data.name);
      }
    });
    fetchTenantUnitType(tenantId, user.tenantSlug).then(ut => {
      if (ut) setTenantUnitType(ut);
    });

    const channel = supabase
      .channel(`sidebar-tenant-${tenantId}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'tenants',
        filter: `id=eq.${tenantId}`,
      }, (payload: any) => {
        if (payload.new?.name !== undefined) setTenantName(payload.new.name);
        if (payload.new?.logo !== undefined) setTenantLogo(payload.new.logo);
        if (payload.new?.unit_type !== undefined) setTenantUnitType(normalizeTenantUnitType(payload.new.unit_type));
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'store_settings',
        filter: `tenant_id=eq.${tenantId}`,
      }, (payload: any) => {
        const ps = payload.new?.print_settings;
        if (ps && typeof ps === 'object' && 'unit_type' in ps) {
          setTenantUnitType(normalizeTenantUnitType(ps.unit_type));
        }
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [user?.tenantId]);

  const items = navItems.filter(item => {
    if (item.vouchersOnly && !isVouchersEnabledForContext(routeSlug, user?.tenantSlug)) return false;
    if (isAdmin) return true;
    if (!item.adminOnly) return true;
    if (item.permissionKey) return permissions[item.permissionKey];
    return false;
  });

  const handleItemClick = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
  };

  return (
    <Sidebar collapsible="icon" className="border-r border-border">
      <SidebarContent className="bg-card flex flex-col">
        {/* Tenant Logo & Trigger */}
        <div className={cn("p-3 flex items-center transition-all", collapsed ? "justify-center px-1" : "justify-between gap-2")}>
          {!collapsed ? (
            <>
              <div className="flex items-center gap-2.5 min-w-0 flex-1 overflow-hidden">
                {tenantLogo ? (
                  <img src={tenantLogo} alt={tenantName} className="h-9 w-9 rounded-lg object-contain bg-muted shrink-0" />
                ) : (
                  <div className="h-9 w-9 rounded-lg bg-primary/10 flex items-center justify-center text-primary font-bold text-sm shrink-0">
                    {tenantName?.charAt(0)?.toUpperCase() || '?'}
                  </div>
                )}
                <div className="min-w-0 pr-1">
                  <p className="font-bold text-foreground text-sm leading-tight truncate">{tenantName || 'Minha Loja'}</p>
                  {tenantUnitType ? (
                    <span
                      className={cn(
                        'inline-block mt-0.5 rounded-full px-1.5 py-0 text-[10px] font-bold uppercase tracking-wide',
                        tenantUnitType === 'filial'
                          ? 'bg-amber-500/20 text-amber-800 dark:text-amber-200'
                          : 'bg-primary/15 text-primary',
                      )}
                    >
                      {getTenantUnitLabel(tenantUnitType)}
                    </span>
                  ) : (
                    <p className="text-[10px] text-muted-foreground truncate">Sistema PDV</p>
                  )}
                </div>
              </div>
              <Tooltip>
                <TooltipTrigger asChild>
                  <SidebarTrigger className="h-8 w-8 shrink-0 hover:bg-accent" />
                </TooltipTrigger>
                <TooltipContent side="right">Recolher menu</TooltipContent>
              </Tooltip>
            </>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <SidebarTrigger className="h-9 w-9 shrink-0 hover:bg-accent" />
              </TooltipTrigger>
              <TooltipContent side="right">Expandir menu</TooltipContent>
            </Tooltip>
          )}
        </div>

        <Separator className="mx-3 w-auto" />

        <LinkedStoreSwitcher variant="sidebar" collapsed={collapsed} />

        <SidebarGroup className="flex-1 py-2">
          <SidebarGroupContent>
            <SidebarMenu>
              {items.map(item => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton asChild>
                    <NavLink
                      to={`/${slug}${item.path}`}
                      end={item.path === ''}
                      className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                      activeClassName="bg-primary text-primary-foreground font-semibold shadow-sm"
                      onClick={handleItemClick}
                    >
                      <item.icon className="h-[18px] w-[18px] shrink-0" />
                      {!collapsed && <span className="text-sm">{item.title}</span>}
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="bg-card border-t border-border p-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              aria-label="Menu do usuário"
              className={`flex items-center gap-3 w-full p-2 rounded-lg hover:bg-muted transition-colors text-left ${collapsed ? 'justify-center' : ''}`}
            >
              <Avatar className="h-8 w-8 shrink-0">
                <AvatarFallback className="bg-primary text-primary-foreground text-xs font-semibold">{initials}</AvatarFallback>
              </Avatar>
              {!collapsed && (
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground leading-tight truncate">{user?.name}</p>
                  <p className="text-[10px] text-muted-foreground truncate">{user?.email}</p>
                </div>
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side={collapsed ? 'right' : 'top'} align="start" className="w-56">
            <DropdownMenuItem onClick={() => { navigate('/configuracoes'); handleItemClick(); }}><UserIcon className="h-4 w-4 mr-2" /> Meu Perfil</DropdownMenuItem>
            <DropdownMenuItem onClick={() => { navigate('/configuracoes'); handleItemClick(); }}><Settings className="h-4 w-4 mr-2" /> Configurações</DropdownMenuItem>
            {user?.role === 'superadmin' && (
              <DropdownMenuItem onClick={() => { window.location.href = '/superadmin'; }}>
                <Shield className="h-4 w-4 mr-2" /> Área Super Admin
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={logout} className="text-destructive"><LogOut className="h-4 w-4 mr-2" /> Sair</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {!collapsed && <PlatformCredit compact className="mt-1.5" />}
      </SidebarFooter>
    </Sidebar>
  );
}
