import React, { createContext, useContext, useState, useEffect, useRef, ReactNode } from 'react';
import { createClient, User as SupabaseUser } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { formatAuthError, withRetry } from '@/lib/auth-errors';
import { withTimeout, TimeoutError } from '@/lib/with-timeout';
import { type TenantUnitType, fetchTenantUnitType } from '@/lib/tenant-unit';
import { isOfflineFirstEnabled } from '@/lib/offline-feature';
import {
  OFFLINE_USER_KEY,
  CACHED_USER_KEY,
  readOfflineUserSnapshot,
  hasUsableSupabaseMemberResponse,
} from '@/lib/offline-auth';
import { isNetworkLikeError } from '@/lib/sync-outbox';
import {
  areStoresLinked,
  clearLegacyTenantCaches,
  clearLinkedStoreSessions,
  getAllLinkedStoreSessions,
  getLinkedPartnerSlug,
  getLinkedStoreSession,
  removeLinkedStoreSession,
  saveLinkedStoreSession,
} from '@/lib/linked-stores';

const LOGIN_TIMEOUT_MS = 15000;
const WARM_SESSION_TIMEOUT_MS = 4000;

function createEphemeralSupabaseClient() {
  return createClient(
    import.meta.env.VITE_SUPABASE_URL,
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  );
}

async function warmPartnerLinkedSession(
  contactEmail: string,
  password: string,
  currentSlug: string,
): Promise<void> {
  try {
    const cleanEmail = String(contactEmail || '').trim().toLowerCase();
    const cleanCurrent = String(currentSlug || '').trim().toLowerCase();
    const partnerSlug = getLinkedPartnerSlug(cleanCurrent);
    if (!partnerSlug || !cleanEmail || cleanEmail.endsWith('@login.izyfood.internal') || !password) {
      return;
    }

    const { data: { session: currentSession } } = await supabase.auth.getSession();
    if (currentSession?.access_token && currentSession?.refresh_token) {
      saveLinkedStoreSession({
        email: cleanEmail,
        slug: cleanCurrent,
        access_token: currentSession.access_token,
        refresh_token: currentSession.refresh_token,
      });
    }

    const attemptPartnerLogin = async () => {
      let partnerAuthEmail = cleanEmail;
      const { data: resolved } = await withTimeout<any>(
        supabase.rpc('resolve_tenant_login', { _slug: partnerSlug, _email: cleanEmail }),
        WARM_SESSION_TIMEOUT_MS,
      );
      if (typeof resolved === 'string' && resolved) partnerAuthEmail = resolved;
      const ephemeral = createEphemeralSupabaseClient();
      return withTimeout(
        ephemeral.auth.signInWithPassword({ email: partnerAuthEmail, password }),
        WARM_SESSION_TIMEOUT_MS,
      );
    };

    let res = await attemptPartnerLogin();
    if (res.error || !res.data?.session) {
      try {
        const { data: synced } = await withTimeout<any>(
          (supabase.rpc as any)('sync_my_linked_store_password', { _target_slug: partnerSlug }),
          WARM_SESSION_TIMEOUT_MS,
        );
        if (synced === true) {
          res = await attemptPartnerLogin();
        }
      } catch {
        // Ignore if sync RPC is unavailable
      }
    }

    if (res.data?.session?.access_token && res.data.session.refresh_token) {
      saveLinkedStoreSession({
        email: cleanEmail,
        slug: partnerSlug,
        access_token: res.data.session.access_token,
        refresh_token: res.data.session.refresh_token,
      });
    }
  } catch {
    // Never block or break primary login if partner warmup fails
  }
}

function getOfflineUser(userId?: string): AppUser | null {
  if (typeof window === 'undefined') return null;
  return readOfflineUserSnapshot<AppUser>(localStorage, userId);
}

export type AppRole = 'admin' | 'atendente' | 'motoboy' | 'superadmin';

export interface AppUser {
  id: string;
  name: string;
  email: string;
  role: AppRole;
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  tenantUnitType?: TenantUnitType | null;
}

interface AuthContextType {
  user: AppUser | null;
  loading: boolean;
  isOfflineAuth: boolean;
  login: (email: string, password: string, slug?: string, selectedStore?: string) => Promise<{ success: boolean; error?: string; role?: AppRole; tenantSlug?: string; stores?: { id: string; name: string; slug: string }[] }>;
  switchLinkedStore: (targetSlug: string, fallbackPassword?: string) => Promise<{ success: boolean; error?: string; needsPassword?: boolean; code?: string }>;
  logout: () => Promise<void>;
  isAdmin: boolean;
}

const AuthContext = createContext<AuthContextType | null>(null);

// One in-flight load per user, shared by login() and onAuthStateChange.
const inflightUserLoads = new Map<string, Promise<AppUser | null>>();

function fetchAppUser(supaUser: SupabaseUser): Promise<AppUser | null> {
  const existing = inflightUserLoads.get(supaUser.id);
  if (existing) return existing;
  const p = loadAppUser(supaUser).finally(() => {
    setTimeout(() => inflightUserLoads.delete(supaUser.id), 2000);
  });
  inflightUserLoads.set(supaUser.id, p);
  return p;
}

async function loadAppUser(supaUser: SupabaseUser): Promise<AppUser | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const offlineCached = getOfflineUser(supaUser.id);
    if (offlineCached) return offlineCached;
  }
  try {
    return await withRetry(async () => {
      const [
        { data: profile, error: profileErr },
        { data: rolesData, error: rolesErr },
        { data: memberData, error: memberErr },
      ] = await Promise.all([
        supabase.from('profiles').select('name, email').eq('id', supaUser.id).maybeSingle(),
        supabase.from('user_roles').select('role').eq('user_id', supaUser.id),
        supabase
          .from('tenant_members')
          .select('tenant_id, role, email, tenants(id, name, slug)')
          .eq('user_id', supaUser.id)
          .limit(1)
          .maybeSingle(),
      ]);

      if (
        !hasUsableSupabaseMemberResponse({
          profileErr,
          rolesErr,
          memberErr,
          hasMember: Boolean(memberData),
        })
      ) {
        const offlineCached = getOfflineUser(supaUser.id);
        const queryErr = memberErr || profileErr || rolesErr;
        if (offlineCached && isNetworkLikeError(queryErr)) {
          return offlineCached;
        }
        throw queryErr || new Error('Falha ao carregar vínculo do usuário');
      }

      const roles = (rolesData || []).map(r => r.role as AppRole);
      if (memberData?.role && !roles.includes(memberData.role as AppRole)) {
        roles.push(memberData.role as AppRole);
      }
      const bestRole: AppRole = roles.includes('superadmin') ? 'superadmin'
        : roles.includes('admin') ? 'admin'
        : roles[0] || 'atendente';

      let tenantId = '';
      let tenantSlug = '';
      let tenantName = '';

      if (memberData) {
        const rawTenant = memberData.tenants as any;
        const tenantObj = Array.isArray(rawTenant) ? rawTenant[0] : rawTenant;
        tenantId = tenantObj?.id || memberData.tenant_id || '';
        tenantSlug = tenantObj?.slug || '';
        tenantName = tenantObj?.name || '';
      }

      // Se não encontrou slug ou tenantId, buscar diretamente na tabela tenants
      if (!tenantId || !tenantSlug) {
        try {
          const { data: tData, error: tErr } = await supabase
            .from('tenants')
            .select('id, name, slug')
            .order('created_at', { ascending: true })
            .limit(1)
            .maybeSingle();
          if (tErr) {
            const offlineCached = getOfflineUser(supaUser.id);
            if (offlineCached && isNetworkLikeError(tErr)) return offlineCached;
          }
          if (tData) {
            tenantId = tData.id;
            tenantSlug = tData.slug;
            tenantName = tData.name;
          }
        } catch (e) {
          console.warn('[Auth] Erro ao buscar tenant fallback:', e);
        }
      }

      const userName = profile?.name || supaUser.user_metadata?.name || supaUser.email?.split('@')[0] || 'Usuário';
      const emailCandidates = [
        (memberData as any)?.email,
        profile?.email,
        supaUser.user_metadata?.contact_email,
        supaUser.email,
      ]
        .map(v => (typeof v === 'string' ? v.trim() : ''))
        .filter(Boolean);
      const userEmail =
        emailCandidates.find(e => !e.toLowerCase().endsWith('@login.izyfood.internal')) ||
        emailCandidates[0] ||
        '';
      const resolvedTenantId = tenantId || 'default';
      const resolvedTenantSlug = tenantSlug || 'default';
      if (resolvedTenantId === 'default' || resolvedTenantSlug === 'default') {
        const offlineCached = getOfflineUser(supaUser.id);
        if (offlineCached) return offlineCached;
      }
      const tenantUnitType = tenantId ? await fetchTenantUnitType(tenantId, tenantSlug) : null;

      return {
        id: supaUser.id,
        name: userName,
        email: userEmail,
        role: bestRole,
        tenantId: resolvedTenantId,
        tenantSlug: resolvedTenantSlug,
        tenantName: tenantName || (bestRole === 'superadmin' ? 'Super Admin' : 'Minha Loja'),
        tenantUnitType,
      };
    }, 2, 600);
  } catch (err) {
    console.error('[Auth] Erro ao carregar dados do usuário:', err);
    const offlineCached = getOfflineUser(supaUser.id);
    if (offlineCached) return offlineCached;
    return {
      id: supaUser.id,
      name: supaUser.email?.split('@')[0] || 'Usuário',
      email: supaUser.email || '',
      role: 'admin',
      tenantId: 'default',
      tenantSlug: 'default',
      tenantName: 'Minha Loja',
    };
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const applyingGeneralLogin = useRef(false);
  const [user, setUserState] = useState<AppUser | null>(() => {
    if (typeof window !== 'undefined') {
      const storedDemo = localStorage.getItem('izyfood_demo_user');
      if (storedDemo) {
        try { return JSON.parse(storedDemo); } catch {}
      }
      const storedCached = localStorage.getItem(CACHED_USER_KEY);
      if (storedCached) {
        try {
          const parsed = JSON.parse(storedCached) as AppUser;
          if (parsed?.tenantId && parsed.tenantId !== 'default' && isOfflineFirstEnabled(parsed.tenantSlug)) {
            localStorage.setItem(OFFLINE_USER_KEY, JSON.stringify(parsed));
          }
          return parsed;
        } catch {}
      }
    }
    return null;
  });

  const [loading, setLoading] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const storedDemo = localStorage.getItem('izyfood_demo_user');
      const storedCached = localStorage.getItem(CACHED_USER_KEY);
      if (storedDemo || storedCached) return false;
    }
    return true;
  });

  const [isOfflineAuth, setIsOfflineAuth] = useState<boolean>(() => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return Boolean(getOfflineUser());
    }
    return false;
  });

  const setUser = (newUser: AppUser | null) => {
    setUserState(newUser);
    if (typeof window !== 'undefined') {
      if (newUser) {
        localStorage.setItem(CACHED_USER_KEY, JSON.stringify(newUser));
        if (newUser.tenantId && newUser.tenantId !== 'default' && isOfflineFirstEnabled(newUser.tenantSlug)) {
          localStorage.setItem(OFFLINE_USER_KEY, JSON.stringify(newUser));
        }
      } else {
        localStorage.removeItem(CACHED_USER_KEY);
        localStorage.removeItem(OFFLINE_USER_KEY);
      }
    }
  };

  useEffect(() => {
    let active = true;

    // Safety timer: resolve loading quickly if session check takes time
    const safetyTimer = setTimeout(() => {
      if (active) setLoading(false);
    }, 800);

    // Set up auth state listener.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (applyingGeneralLogin.current) return;
      if (event === 'INITIAL_SESSION') {
        return;
      }
      if (session?.user) {
        const supaUser = session.user;
        setTimeout(() => {
          if (!active) return;
          fetchAppUser(supaUser)
            .then(appUser => {
              if (active && !applyingGeneralLogin.current) {
                setUser(appUser);
                setLoading(false);
              }
            })
            .catch(() => {
              if (active) setLoading(false);
            });
        }, 0);
      } else {
        if (active) {
          const storedDemo = localStorage.getItem('izyfood_demo_user');
          const offlineFallback = typeof navigator !== 'undefined' && navigator.onLine === false ? getOfflineUser() : null;
          if (offlineFallback) {
            setUser(offlineFallback);
            setIsOfflineAuth(true);
          } else if (!storedDemo) {
            setUser(null);
          }
          setLoading(false);
        }
      }
    });

    // Check existing session (runs once on boot)
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (session?.user) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          const offlineCached = getOfflineUser(session.user.id);
          if (offlineCached && active) {
            setUser(offlineCached);
            setIsOfflineAuth(true);
            setLoading(false);
            return;
          }
        }
        try {
          const appUser = await fetchAppUser(session.user);
          if (active) {
            setUser(appUser);
            setIsOfflineAuth(typeof navigator !== 'undefined' && navigator.onLine === false && Boolean(appUser && isOfflineFirstEnabled(appUser.tenantSlug)));
          }
        } catch (err) {
          console.error('[Auth] Erro na sessão inicial:', err);
          const offlineCached = getOfflineUser(session.user.id);
          if (offlineCached && active) {
            setUser(offlineCached);
            setIsOfflineAuth(true);
          }
        }
      } else {
        const storedDemo = localStorage.getItem('izyfood_demo_user');
        const storedCached = localStorage.getItem(CACHED_USER_KEY);
        const offlineCached = typeof navigator !== 'undefined' && navigator.onLine === false ? getOfflineUser() : null;
        if (offlineCached && active) {
          setUser(offlineCached);
          setIsOfflineAuth(true);
        } else if (storedDemo && active) {
          try { setUser(JSON.parse(storedDemo)); } catch {}
        } else if (storedCached && active) {
          try { setUser(JSON.parse(storedCached)); } catch {}
        }
      }
      if (active) setLoading(false);
    }).catch(err => {
      console.error('[Auth] Erro ao obter sessão inicial:', err);
      const offlineCached = getOfflineUser();
      const storedDemo = localStorage.getItem('izyfood_demo_user');
      const storedCached = localStorage.getItem(CACHED_USER_KEY);
      if (typeof navigator !== 'undefined' && navigator.onLine === false && offlineCached && active) {
        setUser(offlineCached);
        setIsOfflineAuth(true);
      } else if (storedDemo && active) {
        try { setUser(JSON.parse(storedDemo)); } catch {}
      } else if (storedCached && active) {
        try { setUser(JSON.parse(storedCached)); } catch {}
      }
      if (active) setLoading(false);
    });

    return () => {
      active = false;
      clearTimeout(safetyTimer);
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!isOfflineAuth) return;
    let active = true;
    const revalidate = async () => {
      if (!navigator.onLine) return;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user && active) {
          const appUser = await fetchAppUser(session.user);
          if (active && appUser) {
            setUser(appUser);
            setIsOfflineAuth(false);
          }
        }
      } catch {
        // Keep offline snapshot until next connectivity recovery
      }
    };
    window.addEventListener('online', revalidate);
    return () => {
      active = false;
      window.removeEventListener('online', revalidate);
    };
  }, [isOfflineAuth]);

  const login = async (emailStr: string, passwordStr: string, slug?: string, selectedStore?: string) => {
    const cleanEmail = emailStr.trim();
    let authEmail = cleanEmail;
    const cleanPassword = passwordStr;

    if (!cleanEmail || !cleanPassword) {
      return { success: false, error: 'Preencha o e-mail e a senha.' };
    }

    const isDemo = false;

    try {
      const startedAt = Date.now();
      const remaining = () => Math.max(1000, (slug ? LOGIN_TIMEOUT_MS : 25000) - (Date.now() - startedAt));
      if (!slug) {
        const { data, error } = await withTimeout(
          supabase.functions.invoke('general-login', { body: { email: cleanEmail, password: cleanPassword, ...(selectedStore ? { selectedStore } : {}) } }),
          remaining(),
        );
        if (error) return { success: false, error: 'Não foi possível verificar os acessos. Tente novamente em alguns instantes.' };
        if (data?.stores?.length > 1) return { success: false, stores: data.stores as { id: string; name: string; slug: string }[] };
        if (data?.success !== true || !data?.session) return { success: false, error: data?.error || 'E-mail ou senha incorretos. Verifique suas credenciais e tente novamente.' };
        const expectedStore = data.store;
        applyingGeneralLogin.current = true;
        const { data: sessionData, error: sessionError } = await withTimeout(supabase.auth.setSession(data.session), remaining());
        if (sessionError || !sessionData.user) {
          await withTimeout(supabase.auth.signOut({ scope: 'local' }), 3000).catch(() => {});
          setUser(null);
          return { success: false, error: 'Não foi possível iniciar a sessão. Tente novamente.' };
        }
        const appUser = await withTimeout(fetchAppUser(sessionData.user), remaining());
        const matches = expectedStore?.id === 'superadmin'
          ? appUser?.role === 'superadmin'
          : appUser?.tenantId === expectedStore?.id && appUser?.tenantSlug === expectedStore?.slug;
        if (!appUser || !matches) {
          await supabase.auth.signOut({ scope: 'local' });
          setUser(null);
          return { success: false, error: 'Não foi possível confirmar o acesso à loja. Tente novamente.' };
        }
        clearLinkedStoreSessions();
        setUser(appUser);
        if (appUser.role !== 'superadmin' && getLinkedPartnerSlug(appUser.tenantSlug)) {
          await warmPartnerLinkedSession(appUser.email, cleanPassword, appUser.tenantSlug);
        }
        return { success: true, role: appUser.role, tenantSlug: appUser.tenantSlug };
      }
      if (cleanEmail) {
        const { data: resolved } = await withTimeout<any>(
          slug
            ? supabase.rpc('resolve_tenant_login', { _slug: slug, _email: cleanEmail })
            : (supabase.rpc as any)('resolve_login_any', { _email: cleanEmail }),
          remaining(),
        );
        if (typeof resolved === 'string' && resolved) authEmail = resolved;
      }
      const res = await withTimeout(
        supabase.auth.signInWithPassword({ email: authEmail, password: cleanPassword }),
        remaining(),
      );

      if (res.error) {
        if (isDemo) {
          const demoUser: AppUser = {
            id: 'demo-admin-id',
            name: 'Administrador Degust',
            email: cleanEmail,
            role: 'admin',
            tenantId: 'demo-tenant-id',
            tenantSlug: 'demo',
            tenantName: 'Restaurante Degust',
          };
          setUser(demoUser);
          localStorage.setItem('izyfood_demo_user', JSON.stringify(demoUser));
          return { success: true, role: demoUser.role, tenantSlug: demoUser.tenantSlug };
        }
        return { success: false, error: formatAuthError(res.error) };
      }

      let resolvedUser: AppUser | null = null;
      if (res.data?.user) {
        const supaUser = res.data.user;
        localStorage.removeItem('izyfood_demo_user');
        clearLinkedStoreSessions();
        const load = fetchAppUser(supaUser);
        try {
          const appUser = await withTimeout(load, Math.min(8000, remaining()));
          resolvedUser = appUser;
          setUser(appUser);
        } catch {
          let cached: AppUser | null = null;
          try { cached = JSON.parse(localStorage.getItem('izyfood_cached_user') || 'null'); } catch {}
          if (cached && cached.id === supaUser.id) {
            resolvedUser = cached;
            setUser(cached);
            load.then(u => { if (u) setUser(u); }).catch(() => {});
          } else {
            const appUser = await withTimeout(load, 7000);
            resolvedUser = appUser;
            setUser(appUser);
          }
        }
        if (resolvedUser && resolvedUser.role !== 'superadmin' && getLinkedPartnerSlug(resolvedUser.tenantSlug)) {
          await warmPartnerLinkedSession(resolvedUser.email, cleanPassword, resolvedUser.tenantSlug);
        }
      }

      return {
        success: true,
        role: resolvedUser?.role,
        tenantSlug: resolvedUser?.tenantSlug,
      };
    } catch (err: any) {
      if (applyingGeneralLogin.current) {
        await withTimeout(supabase.auth.signOut({ scope: 'local' }), 3000).catch(() => {});
        setUser(null);
      }
      if (isDemo) {
        const demoUser: AppUser = {
          id: 'demo-admin-id',
          name: 'Administrador Degust',
          email: cleanEmail,
          role: 'admin',
          tenantId: 'demo-tenant-id',
          tenantSlug: 'demo',
          tenantName: 'Restaurante Degust',
        };
        setUser(demoUser);
        localStorage.setItem('izyfood_demo_user', JSON.stringify(demoUser));
        return { success: true, role: demoUser.role, tenantSlug: demoUser.tenantSlug };
      }
      if (err instanceof TimeoutError) return { success: false, error: err.message };
      return { success: false, error: formatAuthError(err) };
    } finally {
      applyingGeneralLogin.current = false;
    }
  };

  const switchLinkedStore = async (
    targetSlug: string,
    fallbackPassword?: string,
  ): Promise<{ success: boolean; error?: string; needsPassword?: boolean; code?: string }> => {
    const cleanTarget = String(targetSlug || '').trim().toLowerCase();
    if (!cleanTarget) return { success: false, error: 'Loja de destino inválida.' };

    applyingGeneralLogin.current = true;
    try {
      const currentSlug = (user?.tenantSlug || '').trim().toLowerCase();
      if (currentSlug && !areStoresLinked(currentSlug, cleanTarget)) {
        return { success: false, error: 'Troca não permitida para esta loja.' };
      }

      let contactEmail = user?.email?.trim().toLowerCase() || '';
      if ((!contactEmail || contactEmail.endsWith('@login.izyfood.internal')) && user?.id) {
        const [{ data: memRow }, { data: profRow }] = await Promise.all([
          supabase.from('tenant_members').select('email').eq('user_id', user.id).limit(1).maybeSingle(),
          supabase.from('profiles').select('email').eq('id', user.id).maybeSingle(),
        ]);
        const recovered = [memRow?.email, profRow?.email]
          .map(v => (typeof v === 'string' ? v.trim().toLowerCase() : ''))
          .find(e => e && !e.endsWith('@login.izyfood.internal'));
        if (recovered) contactEmail = recovered;
      }

      const { data: { session: currentSession } } = await supabase.auth.getSession();
      if (
        currentSession?.access_token &&
        currentSession?.refresh_token &&
        contactEmail &&
        currentSlug &&
        getLinkedPartnerSlug(currentSlug)
      ) {
        saveLinkedStoreSession({
          email: contactEmail,
          slug: currentSlug,
          access_token: currentSession.access_token,
          refresh_token: currentSession.refresh_token,
        });
      }

      const restoreCurrentSession = async () => {
        if (currentSession?.access_token && currentSession?.refresh_token) {
          await withTimeout(
            supabase.auth.setSession({
              access_token: currentSession.access_token,
              refresh_token: currentSession.refresh_token,
            }),
            5000,
          ).catch(() => {});
        }
      };

      if (fallbackPassword) {
        if (!contactEmail) return { success: false, error: 'E-mail do usuário não encontrado.' };

        const attemptPartnerSignIn = async () => {
          let authEmail = contactEmail;
          const { data: resolved } = await withTimeout<any>(
            supabase.rpc('resolve_tenant_login', { _slug: cleanTarget, _email: contactEmail }),
            LOGIN_TIMEOUT_MS,
          );
          if (typeof resolved === 'string' && resolved) authEmail = resolved;
          const res = await withTimeout(
            supabase.auth.signInWithPassword({ email: authEmail, password: fallbackPassword }),
            LOGIN_TIMEOUT_MS,
          );
          return { authEmail, res };
        };

        let { authEmail, res } = await attemptPartnerSignIn();
        if (res.error || !res.data?.user) {
          try {
            const { data: synced } = await withTimeout<any>(
              (supabase.rpc as any)('sync_my_linked_store_password', { _target_slug: cleanTarget }),
              LOGIN_TIMEOUT_MS,
            );
            if (synced === true) {
              const retry = await attemptPartnerSignIn();
              authEmail = retry.authEmail;
              res = retry.res;
            }
          } catch {
            // RPC may not be applied yet; fall through to friendly error message
          }
        }
        if (res.error || !res.data?.user || !res.data?.session) {
          if (authEmail !== contactEmail) {
            return {
              success: false,
              error: 'Senha incorreta na loja parceira. Se este usuário foi sincronizado recentemente, execute a sincronização de senhas no banco ou redefina a senha dele na loja parceira.',
            };
          }
          return { success: false, error: formatAuthError(res.error) || 'Senha incorreta.' };
        }
        const appUser = await withTimeout(fetchAppUser(res.data.user), LOGIN_TIMEOUT_MS);
        if (!appUser || appUser.tenantSlug.toLowerCase() !== cleanTarget) {
          await restoreCurrentSession();
          return { success: false, error: 'Não foi possível confirmar o acesso à loja parceira.' };
        }
        saveLinkedStoreSession({
          email: contactEmail,
          slug: cleanTarget,
          access_token: res.data.session.access_token,
          refresh_token: res.data.session.refresh_token,
        });
        clearLegacyTenantCaches();
        try { localStorage.setItem(CACHED_USER_KEY, JSON.stringify(appUser)); } catch {}
        setUser(appUser);
        return { success: true };
      }

      // Instant zero-friction switch using vaulted session tokens
      if (contactEmail) {
        const vaulted = getLinkedStoreSession(contactEmail, cleanTarget);
        if (vaulted) {
          try {
            const { data: sessionData, error: sessionError } = await withTimeout(
              supabase.auth.setSession({
                access_token: vaulted.access_token,
                refresh_token: vaulted.refresh_token,
              }),
              LOGIN_TIMEOUT_MS,
            );
            if (!sessionError && sessionData.user && sessionData.session) {
              const appUser = await withTimeout(fetchAppUser(sessionData.user), LOGIN_TIMEOUT_MS);
              if (
                appUser &&
                appUser.tenantSlug.toLowerCase() === cleanTarget &&
                appUser.email.trim().toLowerCase() === contactEmail
              ) {
                saveLinkedStoreSession({
                  email: contactEmail,
                  slug: cleanTarget,
                  access_token: sessionData.session.access_token,
                  refresh_token: sessionData.session.refresh_token,
                });
                clearLegacyTenantCaches();
                try { localStorage.setItem(CACHED_USER_KEY, JSON.stringify(appUser)); } catch {}
                setUser(appUser);
                return { success: true };
              }
            }
          } catch {
            // Token expired or refresh failed; purge and fall through
          }
          removeLinkedStoreSession(cleanTarget);
          await restoreCurrentSession();
        }
      }

      const { data, error } = await withTimeout(
        supabase.functions.invoke('switch-linked-store', { body: { targetSlug: cleanTarget } }),
        LOGIN_TIMEOUT_MS,
      );
      if (error) {
        try {
          const ctx = (error as any)?.context;
          const status = typeof ctx?.status === 'number' ? ctx.status : undefined;
          const body = await ctx?.json?.();
          if (body?.code === 'NO_PARTNER_ACCOUNT' || ((status === 400 || status === 403) && body?.error)) {
            return {
              success: false,
              code: body.code,
              error: String(body.error),
            };
          }
        } catch {
          // Ignore parse failure and fall back to password prompt
        }
        return {
          success: false,
          needsPassword: true,
          error: 'Confirme sua senha uma única vez para ativar a troca rápida entre lojas.',
        };
      }
      if (data?.code === 'NO_PARTNER_ACCOUNT') {
        return {
          success: false,
          code: 'NO_PARTNER_ACCOUNT',
          error: data.error || 'Seu usuário ainda não possui cadastro na loja parceira.',
        };
      }
      if (data?.success !== true || !data?.session || !data?.store) {
        return {
          success: false,
          error: data?.error || 'Não foi possível trocar de loja. Tente novamente.',
        };
      }

      clearLegacyTenantCaches();
      const { data: sessionData, error: sessionError } = await withTimeout(
        supabase.auth.setSession(data.session),
        LOGIN_TIMEOUT_MS,
      );
      if (sessionError || !sessionData.user) {
        await withTimeout(supabase.auth.signOut({ scope: 'local' }), 3000).catch(() => {});
        setUser(null);
        return { success: false, error: 'Não foi possível iniciar a sessão na loja parceira.' };
      }
      const appUser = await withTimeout(fetchAppUser(sessionData.user), LOGIN_TIMEOUT_MS);
      const matches =
        appUser &&
        appUser.tenantId === data.store.id &&
        appUser.tenantSlug.toLowerCase() === String(data.store.slug || '').toLowerCase();
      if (!appUser || !matches) {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        setUser(null);
        return { success: false, error: 'Não foi possível confirmar o acesso à loja parceira.' };
      }
      if (contactEmail && sessionData.session?.access_token && sessionData.session?.refresh_token) {
        saveLinkedStoreSession({
          email: contactEmail,
          slug: cleanTarget,
          access_token: sessionData.session.access_token,
          refresh_token: sessionData.session.refresh_token,
        });
      }
      try { localStorage.setItem(CACHED_USER_KEY, JSON.stringify(appUser)); } catch {}
      setUser(appUser);
      return { success: true };
    } catch (err: any) {
      if (err instanceof TimeoutError) {
        return { success: false, needsPassword: !fallbackPassword, error: err.message };
      }
      return { success: false, needsPassword: !fallbackPassword, error: err?.message || 'Erro ao trocar de loja.' };
    } finally {
      applyingGeneralLogin.current = false;
    }
  };

  const logout = async () => {
    const vaulted = getAllLinkedStoreSessions();
    clearLinkedStoreSessions();
    let currentRefreshToken: string | undefined;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      currentRefreshToken = session?.refresh_token;
    } catch {
      // Ignore session read error during logout
    }
    localStorage.removeItem('izyfood_demo_user');
    localStorage.removeItem('izyfood_cached_user');
    localStorage.removeItem(OFFLINE_USER_KEY);
    setIsOfflineAuth(false);
    await Promise.all(
      vaulted
        .filter(entry => entry.refresh_token && entry.refresh_token !== currentRefreshToken)
        .map(async entry => {
          try {
            const ephemeral = createEphemeralSupabaseClient();
            await withTimeout(
              ephemeral.auth.setSession({
                access_token: entry.access_token,
                refresh_token: entry.refresh_token,
              }),
              2500,
            );
            await withTimeout(ephemeral.auth.signOut({ scope: 'local' }), 2500);
          } catch {
            // Best-effort revocation only
          }
        }),
    );
    try {
      await supabase.auth.signOut();
    } catch (err) {
      console.warn('[Auth] Erro durante o logout:', err);
    }
    setUser(null);
    window.location.assign('/login');
  };

  return (
    <AuthContext.Provider value={{ user, loading, isOfflineAuth, login, switchLinkedStore, logout, isAdmin: user?.role === 'admin' || user?.role === 'superadmin' }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be inside AuthProvider');
  return ctx;
};
