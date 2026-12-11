import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { makeTenantLoginEmail } from "../_shared/tenant-login.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Verify caller is superadmin
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Não autorizado" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user: caller } } = await callerClient.auth.getUser();
    if (!caller) {
      return new Response(JSON.stringify({ error: "Não autorizado" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Check superadmin role
    const { data: roleCheck } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", caller.id)
      .eq("role", "superadmin")
      .single();

    if (!roleCheck) {
      return new Response(JSON.stringify({ error: "Apenas superadmins podem criar tenants" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { name, slug: requestedSlug, admin_email, admin_password, admin_name, business_types, unit_type } = await req.json();

    if (!name || !requestedSlug || !admin_email || !admin_password || !admin_name) {
      return new Response(JSON.stringify({ error: "Campos obrigatórios: name, slug, admin_email, admin_password, admin_name" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
    const RESERVED = new Set(["login", "superadmin", "admin", "api", "auth", "loja-padrao", "pdv", "home"]);
    let slug: string = String(requestedSlug).trim().toLowerCase();

    if (slug.length < 3 || slug.length > 40 || !SLUG_RE.test(slug)) {
      return new Response(JSON.stringify({ error: "Slug inválido. Use 3–40 caracteres, apenas letras minúsculas, números e hífens." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (RESERVED.has(slug)) {
      return new Response(JSON.stringify({ error: `Slug reservado: "${slug}". Escolha outro.` }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Auto-suffix on collision (base, base-2, base-3, …)
    const base = slug;
    for (let i = 1; i <= 50; i++) {
      const candidate = i === 1 ? base : `${base}-${i}`;
      const { data: exists } = await supabase.from("tenants").select("id").eq("slug", candidate).maybeSingle();
      if (!exists) { slug = candidate; break; }
      if (i === 50) {
        return new Response(JSON.stringify({ error: "Não foi possível gerar um slug único" }), {
          status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const fail = (msg: string, status = 400) => new Response(JSON.stringify({ error: msg }), {
      status, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
    const email = String(admin_email).trim().toLowerCase();
    if (String(admin_password).length < 6) return fail("A senha deve ter pelo menos 6 caracteres.");


    // 1. Create tenant
    const insertPayload: Record<string, any> = { name, slug };
    if (Array.isArray(business_types)) {
      insertPayload.business_types = business_types;
    }
    if (unit_type === 'matriz' || unit_type === 'filial') {
      insertPayload.unit_type = unit_type;
    }
    let { data: tenant, error: tenantError } = await supabase
      .from("tenants")
      .insert(insertPayload)
      .select()
      .single();

    if (
      tenantError &&
      (tenantError.message?.includes('business_types') ||
        tenantError.message?.includes('unit_type') ||
        (tenantError as any).code === '42703')
    ) {
      const fallback = await supabase
        .from("tenants")
        .insert({ name, slug })
        .select()
        .single();
      tenant = fallback.data;
      tenantError = fallback.error;
    }

    if (tenantError) throw tenantError;

    const rollback = async () => {
      for (const t of ["store_tables", "tenant_plans", "store_settings", "printer_configs", "tenant_members"]) {
        await supabase.from(t).delete().eq("tenant_id", tenant.id);
      }
      await supabase.from("tenants").delete().eq("id", tenant.id);
    };

    // 2. Create admin user
    const loginEmail = makeTenantLoginEmail(slug);
    const { data: userData, error: userError } = await supabase.auth.admin.createUser({
      email: loginEmail,
      password: admin_password,
      email_confirm: true,
      user_metadata: { name: admin_name, tenant_id: tenant.id, role: "admin", contact_email: email },
    });

    if (userError || !userData?.user) {
      await rollback();
      const m = (userError?.message || "").toLowerCase();
      let msg = `Não foi possível criar o administrador: ${userError?.message || "erro desconhecido"}`;
      if (m.includes("pwned") || m.includes("weak") || m.includes("password")) {
        msg = "Senha recusada por ser fraca ou já vazada na internet. Escolha uma senha mais forte (letras, números e símbolos).";
      } else if (m.includes("already") || m.includes("exists")) {
        msg = "Este e-mail já está cadastrado. Use outro e-mail para o administrador.";
      }
      return fail(msg);
    }

    // Ensure membership and role
    await supabase.from("tenant_members").upsert(
      { user_id: userData.user.id, tenant_id: tenant.id, role: "admin", email, login_email: loginEmail },
      { onConflict: "user_id,tenant_id" },
    );
    await supabase.from("user_roles").upsert(
      { user_id: userData.user.id, role: "admin" },
      { onConflict: "user_id,role" },
    );

    // 3. Create store_settings for the new tenant
    // First, get the default template tenant settings
    const { data: defaultSettings } = await supabase
      .from("store_settings")
      .select("service_fee_percentage, table_count")
      .order("created_at", { ascending: true })
      .limit(1)
      .single();

    await supabase.from("store_settings").insert({
      tenant_id: tenant.id,
      table_count: defaultSettings?.table_count ?? 20,
      service_fee_percentage: defaultSettings?.service_fee_percentage ?? 0,
    });

    // 4. Copy default printer configs from template tenant (oldest tenant = template)
    const { data: templateTenant } = await supabase
      .from("tenants")
      .select("id")
      .order("created_at", { ascending: true })
      .limit(1)
      .single();

    if (templateTenant && templateTenant.id !== tenant.id) {
      const { data: defaultPrinters } = await supabase
        .from("printer_configs")
        .select("name, connection_type, address, paper_width, is_default")
        .eq("tenant_id", templateTenant.id);

      if (defaultPrinters && defaultPrinters.length > 0) {
        const printerInserts = defaultPrinters.map(p => ({
          ...p,
          tenant_id: tenant.id,
        }));
        await supabase.from("printer_configs").insert(printerInserts);
      }
    }

    return new Response(JSON.stringify({
      success: true,
      tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug },
      admin: { id: userData.user.id, email: admin_email },
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
