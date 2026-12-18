const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { areStoresLinked } from '../_shared/linked-stores.ts';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ success: false, error: 'Método não permitido.' }, 405);

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ success: false, error: 'Não autenticado.' }, 401);

    const url = Deno.env.get('SUPABASE_URL');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !anonKey || !serviceKey) {
      return json({ success: false, error: 'Serviço indisponível.' }, 503);
    }

    const rawBody = await req.json().catch(() => null);
    const rawSlug = rawBody && typeof rawBody === 'object' ? (rawBody as any).targetSlug : null;
    const targetSlug = typeof rawSlug === 'string' ? rawSlug.trim().toLowerCase() : '';
    if (!targetSlug || targetSlug.length > 80) {
      return json({ success: false, error: 'Loja de destino inválida.' }, 400);
    }

    const anonClient = createClient(url, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user: caller }, error: callerErr } = await anonClient.auth.getUser();
    if (callerErr || !caller) {
      return json({ success: false, error: 'Sessão inválida.' }, 401);
    }

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: sourceMember, error: sourceErr } = await admin
      .from('tenant_members')
      .select('user_id, email, tenant_id, tenants!inner(id, name, slug, active)')
      .eq('user_id', caller.id)
      .eq('tenants.active', true)
      .order('created_at')
      .limit(1)
      .maybeSingle();

    if (sourceErr || !sourceMember) {
      return json({ success: false, error: 'Vínculo de loja atual não encontrado.' }, 403);
    }

    const rawSourceTenant = sourceMember.tenants;
    const sourceTenant = Array.isArray(rawSourceTenant) ? rawSourceTenant[0] : rawSourceTenant;
    if (!sourceTenant || !areStoresLinked(sourceTenant.slug, targetSlug)) {
      return json({ success: false, error: 'Troca não permitida para esta loja.' }, 403);
    }

    const { data: targetTenant, error: targetTenantErr } = await admin
      .from('tenants')
      .select('id, name, slug, active')
      .ilike('slug', targetSlug)
      .eq('active', true)
      .limit(1)
      .maybeSingle();

    if (targetTenantErr || !targetTenant) {
      return json({ success: false, error: 'Loja parceira indisponível.' }, 404);
    }

    const { data: profile } = await admin
      .from('profiles')
      .select('email')
      .eq('id', caller.id)
      .maybeSingle();

    const contactEmail = String(sourceMember.email || profile?.email || '').trim().toLowerCase();
    if (!contactEmail) {
      return json({
        success: false,
        code: 'NO_PARTNER_ACCOUNT',
        error: 'Seu usuário não possui e-mail cadastrado para vincular à loja parceira.',
      });
    }

    const exactEmail = contactEmail.replace(/[\\%_]/g, v => '\\' + v);
    let { data: targetMember } = await admin
      .from('tenant_members')
      .select('user_id, login_email, email')
      .eq('tenant_id', targetTenant.id)
      .ilike('email', exactEmail)
      .limit(1)
      .maybeSingle();

    if (!targetMember?.user_id) {
      const { data: targetMembers } = await admin
        .from('tenant_members')
        .select('user_id, login_email, email')
        .eq('tenant_id', targetTenant.id);
      const targetUserIds = (targetMembers || []).map((m: any) => m.user_id).filter(Boolean);
      if (targetUserIds.length > 0) {
        const { data: matchedProfile } = await admin
          .from('profiles')
          .select('id, email')
          .in('id', targetUserIds)
          .ilike('email', exactEmail)
          .limit(1)
          .maybeSingle();
        if (matchedProfile?.id) {
          targetMember = (targetMembers || []).find((m: any) => m.user_id === matchedProfile.id) || null;
        }
      }
    }

    if (!targetMember?.user_id) {
      return json({
        success: false,
        code: 'NO_PARTNER_ACCOUNT',
        error: 'Seu usuário ainda não possui cadastro na loja parceira. Peça ao administrador para sincronizar a equipe em Configurações → Usuários.',
      });
    }

    let targetLoginEmail = targetMember.login_email ? String(targetMember.login_email).trim().toLowerCase() : '';
    if (!targetLoginEmail) {
      const { data: authData } = await admin.auth.admin.getUserById(targetMember.user_id);
      targetLoginEmail = String(authData?.user?.email || '').trim().toLowerCase();
    }
    if (!targetLoginEmail) {
      return json({ success: false, error: 'Não foi possível localizar a credencial da loja parceira.' }, 500);
    }

    const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
      type: 'magiclink',
      email: targetLoginEmail,
    });
    const hashedToken = linkData?.properties?.hashed_token;
    if (linkErr || !hashedToken) {
      return json({ success: false, error: 'Não foi possível autenticar na loja parceira.' }, 500);
    }

    const temp = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    let { data: verifyData, error: verifyErr } = await temp.auth.verifyOtp({
      token_hash: hashedToken,
      type: 'magiclink',
    });
    if (verifyErr || !verifyData?.user || !verifyData?.session) {
      const retry = await temp.auth.verifyOtp({
        token_hash: hashedToken,
        type: 'email',
      });
      verifyData = retry.data;
      verifyErr = retry.error;
    }
    if (verifyErr || !verifyData?.user || !verifyData?.session) {
      return json({ success: false, error: 'Não foi possível iniciar a sessão na loja parceira.' }, 500);
    }
    if (verifyData.user.id !== targetMember.user_id) {
      await temp.auth.signOut({ scope: 'local' }).catch(() => {});
      return json({ success: false, error: 'Falha na validação de segurança da troca de loja.' }, 403);
    }

    return json({
      success: true,
      store: {
        id: targetTenant.id,
        name: targetTenant.name,
        slug: targetTenant.slug,
      },
      session: {
        access_token: verifyData.session.access_token,
        refresh_token: verifyData.session.refresh_token,
      },
    });
  } catch (err: any) {
    return json({ success: false, error: err?.message || 'Erro ao trocar de loja.' }, 500);
  }
});
