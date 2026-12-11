import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import { resolveGeneralLogin, LOGIN_UNAVAILABLE, type VerifiedLogin } from './resolve.ts';

const bodySchema = z.object({
  email: z.string().trim().email().max(254).transform(v => v.toLowerCase()),
  password: z.string().min(1).max(1024),
  selectedStore: z.union([z.string().uuid(), z.literal('superadmin')]).optional(),
}).strict();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ success: false, error: 'Método não permitido.' }, 405);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  const boundedFetch: typeof fetch = (input, init) => {
    const requestUrl = input instanceof Request ? input.url : String(input);
    // Cleanup must remain possible after the verification deadline has elapsed.
    const signal = requestUrl.includes('/auth/v1/logout') ? AbortSignal.timeout(5000) : controller.signal;
    return fetch(input, { ...init, signal });
  };
  try {
    const parsed = bodySchema.safeParse(await req.json());
    if (!parsed.success) return json({ success: false, error: 'Informe um e-mail válido e a senha.' }, 400);
    const { email, password, selectedStore } = parsed.data;
    const url = Deno.env.get('SUPABASE_URL');
    const key = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !key || !serviceKey) return json({ success: false, error: LOGIN_UNAVAILABLE }, 503);
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: boundedFetch } });
    // Escape LIKE metacharacters: an e-mail is an exact case-insensitive lookup, not a search pattern.
    const exactEmail = email.replace(/[\\%_]/g, v => '\\' + v);
    const { data: members, error: memberError } = await admin.from('tenant_members')
      .select('user_id, login_email, tenants!inner(active)')
      .ilike('email', exactEmail).eq('tenants.active', true).limit(21);
    if (memberError || !members || members.length > 20) return json({ success: false, error: LOGIN_UNAVAILABLE }, 503);
    const candidates = members.map(m => m.login_email || email);
    // Keep direct-email legacy and Super Admin accounts, without exposing their existence.
    candidates.push(email);
    const verify = async (candidate: string): Promise<VerifiedLogin | null> => {
      const temp = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: boundedFetch } });
      const { data, error } = await temp.auth.signInWithPassword({ email: candidate, password });
      if (error) {
        if (error.code === 'invalid_credentials' || error.code === 'email_not_confirmed' || error.code === 'user_banned') return null;
        throw new Error('Verification unavailable');
      }
      if (!data.user || !data.session) throw new Error('Missing authenticated session');
      // Local scope revokes only this probe, never other devices or the owner's session.
      const dispose = async () => {
        const { error: cleanupError } = await temp.auth.signOut({ scope: 'local' });
        if (cleanupError) throw new Error('Probe cleanup unavailable');
      };
      try {
        const [{ data: roles, error: roleError }, { data: links, error: linkError }] = await Promise.all([
          admin.from('user_roles').select('role').eq('user_id', data.user.id),
          admin.from('tenant_members').select('tenant_id, tenants!inner(id, name, slug, active)')
            .eq('user_id', data.user.id).eq('tenants.active', true).order('created_at').limit(1),
        ]);
        if (roleError || linkError) throw new Error('Authorization unavailable');
        const superadmin = roles?.some(r => r.role === 'superadmin');
        const raw = links?.[0]?.tenants;
        const store = Array.isArray(raw) ? raw[0] : raw;
        if (!superadmin && !store) { await dispose(); return null; }
        // Re-read active membership after password validation, never trust a browser-selected store.
        return {
          userId: data.user.id,
          store: superadmin ? { id: 'superadmin', name: 'Super Admin', slug: '' } : { id: store!.id, name: store!.name, slug: store!.slug },
          session: { access_token: data.session.access_token, refresh_token: data.session.refresh_token },
          dispose,
        };
      } catch {
        await dispose();
        throw new Error('Authorization unavailable');
      }
    };
    const result = await resolveGeneralLogin(candidates, verify, selectedStore);
    return json(result, 'error' in result && result.error === LOGIN_UNAVAILABLE ? 503 : 200);
  } catch {
    return json({ success: false, error: LOGIN_UNAVAILABLE }, 503);
  } finally { clearTimeout(timer); }
});
