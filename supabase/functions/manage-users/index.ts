const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { makeTenantLoginEmail } from '../_shared/tenant-login.ts'
import { getLinkedPartnerSlug } from '../_shared/linked-stores.ts'

async function createTenantAccount(
  adminClient: any,
  params: {
    tenantId: string
    tenantSlug: string
    email: string
    password: string
    name: string
    phone?: string | null
    role: string
    commission?: number | string | null
    permissionsRow?: Record<string, any> | null
  },
) {
  const contact = String(params.email).trim().toLowerCase()
  const loginEmail = makeTenantLoginEmail(params.tenantSlug)
  const { data, error } = await adminClient.auth.admin.createUser({
    email: loginEmail,
    password: params.password,
    email_confirm: true,
    user_metadata: {
      name: params.name,
      role: params.role,
      tenant_id: params.tenantId,
      phone: params.phone || null,
      contact_email: contact,
    },
  })
  if (error) return { user: null, error }

  const uid = data.user!.id
  await adminClient
    .from('profiles')
    .update({
      name: params.name,
      email: contact,
      ...(params.phone ? { phone: params.phone } : {}),
    })
    .eq('id', uid)

  await adminClient.from('user_roles').upsert({ user_id: uid, role: params.role }, { onConflict: 'user_id,role' })

  const { error: memberErr } = await adminClient.from('tenant_members').upsert(
    { user_id: uid, tenant_id: params.tenantId, role: params.role, email: contact, login_email: loginEmail },
    { onConflict: 'user_id,tenant_id' },
  )
  if (memberErr) return { user: null, error: memberErr }

  if (params.commission !== undefined && params.commission !== null && params.commission !== '') {
    const commissionVal = parseFloat(String(params.commission).replace(',', '.')) || 0
    await adminClient
      .from('tenant_members')
      .update({ commission_percentage: commissionVal })
      .eq('user_id', uid)
      .eq('tenant_id', params.tenantId)
  }

  if (params.permissionsRow) {
    const permCopy: Record<string, any> = { ...params.permissionsRow }
    delete permCopy.id
    delete permCopy.user_id
    delete permCopy.tenant_id
    delete permCopy.created_at
    delete permCopy.updated_at
    await adminClient
      .from('attendant_permissions')
      .upsert({ ...permCopy, user_id: uid, tenant_id: params.tenantId }, { onConflict: 'user_id,tenant_id' })
  }

  return { user: data.user, error: null }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const json = (body: any, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json({ error: 'No authorization' }, 401)

    const anonClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } }
    )
    const { data: { user: caller } } = await anonClient.auth.getUser()
    if (!caller) return json({ error: 'Unauthorized' }, 401)

    const { data: roles } = await anonClient.from('user_roles').select('role').eq('user_id', caller.id)
    const callerRoles = (roles || []).map((r: any) => r.role)
    const isSuperadmin = callerRoles.includes('superadmin')
    if (!callerRoles.includes('admin') && !isSuperadmin) return json({ error: 'Forbidden' }, 403)

    const body = await req.json()
    const { action } = body

    const adminClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    )

    if (action === 'list') {
      if (!isSuperadmin) return json({ error: 'Apenas superadmin pode listar todos os usuários' }, 403)

      const { data: { users: authUsers }, error: authErr } = await adminClient.auth.admin.listUsers({ perPage: 1000 })
      if (authErr) return json({ error: authErr.message }, 400)

      const { data: profiles } = await adminClient.from('profiles').select('*')
      const { data: members } = await adminClient.from('tenant_members').select('user_id, tenant_id, role, tenants(name, slug)')
      const { data: roles } = await adminClient.from('user_roles').select('user_id, role')

      const combined = (authUsers || []).map((u: any) => {
        const prof = (profiles || []).find((p: any) => p.id === u.id)
        const mem = (members || []).find((m: any) => m.user_id === u.id)
        const rol = (roles || []).find((r: any) => r.user_id === u.id)
        const tenant = (mem?.tenants as any)
        const role = rol?.role || mem?.role || u.user_metadata?.role || 'atendente'
        return {
          id: u.id,
          name: prof?.name || u.user_metadata?.name || u.email?.split('@')[0] || 'Usuário',
          email: prof?.email || u.user_metadata?.contact_email || u.email || '',
          phone: prof?.phone || u.user_metadata?.phone || '',
          role,
          tenantId: tenant ? (mem?.tenant_id || '') : '',
          tenantName: tenant?.name || '—',
          tenantSlug: tenant?.slug || '',
          createdAt: u.created_at,
          lastSignInAt: u.last_sign_in_at,
        }
      }).filter((u: any) => u.role === 'superadmin' || (u.tenantId && u.tenantName && u.tenantName !== '—'))

      return json({ success: true, users: combined })
    }

    if (action === 'create') {
      const { email, password, name, phone, role, tenant_id, commission, mirror_to_linked_store } = body
      if (!email || !password || !name || !role || !tenant_id) return json({ error: 'Campos obrigatórios: email, senha, nome, função e loja' }, 400)
      if (String(password).length < 6) return json({ error: 'A senha deve conter no mínimo 6 caracteres.' }, 400)

      const contact = String(email).trim().toLowerCase()
      const { data: dup } = await adminClient.from('tenant_members').select('id').eq('tenant_id', tenant_id).ilike('email', contact).maybeSingle()
      if (dup) return json({ error: 'Este e-mail já está cadastrado nesta loja.' }, 400)
      const { data: t } = await adminClient.from('tenants').select('id, slug').eq('id', tenant_id).maybeSingle()
      if (!t) return json({ error: 'Loja não encontrada' }, 400)

      const { user: createdUser, error } = await createTenantAccount(adminClient, {
        tenantId: tenant_id,
        tenantSlug: t.slug,
        email: contact,
        password,
        name,
        phone: phone || null,
        role,
        commission,
      })
      if (error || !createdUser) {
        const m = (error?.message || '').toLowerCase()
        let msg = error?.message || 'Erro ao criar usuário.'
        if (m.includes('weak') || m.includes('pwned') || m.includes('known')) msg = 'Senha recusada por ser fraca ou já vazada na internet. Use uma senha mais forte.'
        else if (m.includes('already')) msg = 'Este e-mail já está cadastrado no sistema.'
        return json({ error: msg }, 400)
      }

      let mirroredToPartner = false
      if (mirror_to_linked_store === true && role !== 'superadmin') {
        const partnerSlug = getLinkedPartnerSlug(t.slug)
        if (partnerSlug) {
          const { data: partnerTenant } = await adminClient
            .from('tenants')
            .select('id, slug, active')
            .ilike('slug', partnerSlug)
            .eq('active', true)
            .maybeSingle()
          if (partnerTenant?.id) {
            const { data: partnerDup } = await adminClient
              .from('tenant_members')
              .select('id')
              .eq('tenant_id', partnerTenant.id)
              .ilike('email', contact)
              .maybeSingle()
            if (!partnerDup) {
              const mirrored = await createTenantAccount(adminClient, {
                tenantId: partnerTenant.id,
                tenantSlug: partnerTenant.slug,
                email: contact,
                password,
                name,
                phone: phone || null,
                role,
                commission,
              })
              mirroredToPartner = !mirrored.error && Boolean(mirrored.user)
            }
          }
        }
      }

      return json({ success: true, user: createdUser, mirroredToPartner })
    }

    if (action === 'sync_linked_store_users') {
      let sourceTenantId = body.tenant_id as string | undefined
      if (!sourceTenantId) {
        const { data: callerMem } = await adminClient
          .from('tenant_members')
          .select('tenant_id')
          .eq('user_id', caller.id)
          .limit(1)
          .maybeSingle()
        sourceTenantId = callerMem?.tenant_id
      }
      if (!sourceTenantId) return json({ error: 'Loja não identificada.' }, 400)

      if (!isSuperadmin) {
        const { data: callerInTenant } = await adminClient
          .from('tenant_members')
          .select('id')
          .eq('user_id', caller.id)
          .eq('tenant_id', sourceTenantId)
          .maybeSingle()
        if (!callerInTenant) return json({ error: 'Forbidden' }, 403)
      }

      const { data: sourceTenant } = await adminClient
        .from('tenants')
        .select('id, name, slug, active')
        .eq('id', sourceTenantId)
        .maybeSingle()
      if (!sourceTenant) return json({ error: 'Loja não encontrada.' }, 404)

      const partnerSlug = getLinkedPartnerSlug(sourceTenant.slug)
      if (!partnerSlug) {
        return json({ error: 'Esta loja não possui uma loja parceira vinculada.' }, 400)
      }

      const { data: partnerTenant } = await adminClient
        .from('tenants')
        .select('id, name, slug, active')
        .ilike('slug', partnerSlug)
        .eq('active', true)
        .maybeSingle()
      if (!partnerTenant) return json({ error: 'Loja parceira não encontrada ou inativa.' }, 404)

      const syncOneDirection = async (fromTenant: any, toTenant: any) => {
        const { data: fromMembers, error: fromErr } = await adminClient
          .from('tenant_members')
          .select('user_id, email, role, commission_percentage')
          .eq('tenant_id', fromTenant.id)
        if (fromErr) throw new Error(`Erro ao ler equipe de ${fromTenant.name}: ${fromErr.message}`)

        const { data: toMembers, error: toErr } = await adminClient
          .from('tenant_members')
          .select('user_id, email')
          .eq('tenant_id', toTenant.id)
        if (toErr) throw new Error(`Erro ao ler equipe de ${toTenant.name}: ${toErr.message}`)

        const existingEmails = new Set<string>(
          (toMembers || []).map((m: any) => String(m.email || '').trim().toLowerCase()).filter(Boolean),
        )
        const toUserIds = (toMembers || [])
          .filter((m: any) => !String(m.email || '').trim() && m.user_id)
          .map((m: any) => m.user_id)
        if (toUserIds.length > 0) {
          const { data: toProfiles } = await adminClient
            .from('profiles')
            .select('id, email')
            .in('id', toUserIds)
          for (const p of (toProfiles || [])) {
            const pe = String(p.email || '').trim().toLowerCase()
            if (pe) existingEmails.add(pe)
          }
        }

        const fromUserIds = (fromMembers || []).map((m: any) => m.user_id).filter(Boolean)
        if (fromUserIds.length === 0) return { created: 0, skipped: 0, failed: 0, errors: [] as { email: string; error: string }[] }

        const [{ data: profiles }, { data: rolesRows }, { data: permsRows }] = await Promise.all([
          adminClient.from('profiles').select('id, name, email, phone').in('id', fromUserIds),
          adminClient.from('user_roles').select('user_id, role').in('user_id', fromUserIds),
          adminClient.from('attendant_permissions').select('*').eq('tenant_id', fromTenant.id).in('user_id', fromUserIds),
        ])

        let created = 0
        let skipped = 0
        let failed = 0
        const errors: { email: string; error: string }[] = []
        for (const mem of (fromMembers || [])) {
          const prof = (profiles || []).find((p: any) => p.id === mem.user_id)
          const userRoles = (rolesRows || []).filter((r: any) => r.user_id === mem.user_id).map((r: any) => r.role)
          if (userRoles.includes('superadmin')) {
            skipped += 1
            continue
          }
          const contact = String(mem.email || prof?.email || '').trim().toLowerCase()
          if (!contact || existingEmails.has(contact)) {
            skipped += 1
            continue
          }
          const role = userRoles.includes('admin')
            ? 'admin'
            : (userRoles[0] || mem.role || 'atendente')
          const permRow = (permsRows || []).find((p: any) => p.user_id === mem.user_id) || null
          const generatedPassword = `${crypto.randomUUID().replace(/-/g, '')}Aa1!`
          const result = await createTenantAccount(adminClient, {
            tenantId: toTenant.id,
            tenantSlug: toTenant.slug,
            email: contact,
            password: generatedPassword,
            name: prof?.name || contact.split('@')[0],
            phone: prof?.phone || null,
            role,
            commission: mem.commission_percentage ?? 0,
            permissionsRow: permRow,
          })
          if (!result.error && result.user) {
            existingEmails.add(contact)
            created += 1
          } else {
            failed += 1
            errors.push({ email: contact, error: result.error?.message || 'Erro desconhecido ao criar conta.' })
          }
        }
        return { created, skipped, failed, errors }
      }

      const sourceToPartner = await syncOneDirection(sourceTenant, partnerTenant)
      const partnerToSource = await syncOneDirection(partnerTenant, sourceTenant)

      // Best-effort password hash & permissions sync (requires migration 20261218223000)
      let passwordsSynced = 0
      try {
        const [{ data: sp1 }, { data: sp2 }] = await Promise.all([
          adminClient.rpc('sync_linked_store_passwords', {
            _source_tenant_id: sourceTenant.id,
            _target_tenant_id: partnerTenant.id,
            _overwrite_existing: false,
          }),
          adminClient.rpc('sync_linked_store_passwords', {
            _source_tenant_id: partnerTenant.id,
            _target_tenant_id: sourceTenant.id,
            _overwrite_existing: false,
          }),
        ])
        passwordsSynced = (Number(sp1) || 0) + (Number(sp2) || 0)
      } catch {
        // Ignore if RPC is not yet deployed
      }

      const createdCount = sourceToPartner.created + partnerToSource.created
      const skippedCount = sourceToPartner.skipped + partnerToSource.skipped
      const failedCount = sourceToPartner.failed + partnerToSource.failed
      const errors = [...sourceToPartner.errors, ...partnerToSource.errors]

      return json({
        success: createdCount > 0 || failedCount === 0,
        createdCount,
        skippedCount,
        failedCount,
        passwordsSynced,
        errors,
        sourceToPartner: sourceToPartner.created,
        partnerToSource: partnerToSource.created,
        partnerName: partnerTenant.name,
        ...(failedCount > 0 && createdCount === 0 ? { error: `${errors[0].email}: ${errors[0].error}` } : {}),
      })
    }

    if (action === 'update') {
      const { user_id, name, email, phone, role, tenant_id } = body
      if (!user_id) return json({ error: 'user_id obrigatório' }, 400)

      // Real e-mail is per tenant; the sign-in address never changes.
      const contact = email ? String(email).trim().toLowerCase() : undefined
      const { data: mem } = await adminClient.from('tenant_members').select('tenant_id').eq('user_id', user_id).limit(1).maybeSingle()
      const targetTenant = tenant_id || mem?.tenant_id
      if (contact && targetTenant) {
        const { data: dup } = await adminClient.from('tenant_members').select('user_id').eq('tenant_id', targetTenant).ilike('email', contact).neq('user_id', user_id).maybeSingle()
        if (dup) return json({ error: 'Este e-mail já está cadastrado nesta loja.' }, 400)
      }

      // Update profile
      const profilePatch: any = {}
      if (name !== undefined) profilePatch.name = name
      if (contact !== undefined) profilePatch.email = contact
      if (phone !== undefined) profilePatch.phone = phone
      if (Object.keys(profilePatch).length > 0) {
        await adminClient.from('profiles').update(profilePatch).eq('id', user_id)
      }

      // Update role (replace all roles with the new one)
      if (role) {
        await adminClient.from('user_roles').delete().eq('user_id', user_id)
        await adminClient.from('user_roles').insert({ user_id, role })
      }

      // Update tenant membership (single tenant per user in this app)
      const memberPatch: any = {}
      if (tenant_id) memberPatch.tenant_id = tenant_id
      if (role) memberPatch.role = role
      if (contact) memberPatch.email = contact
      if (Object.keys(memberPatch).length > 0) {
        if (mem) {
          const { error } = await adminClient.from('tenant_members').update(memberPatch).eq('user_id', user_id)
          if (error) return json({ error: error.message }, 400)
        } else if (tenant_id) {
          const { data: au } = await adminClient.auth.admin.getUserById(user_id)
          await adminClient.from('tenant_members').insert({ user_id, tenant_id, role: role || 'atendente', email: contact, login_email: au?.user?.email?.toLowerCase() })
        }
      }

      return json({ success: true })
    }

    if (action === 'delete') {
      const { user_id } = body
      if (!user_id) return json({ error: 'user_id required' }, 400)
      await adminClient.from('attendant_permissions').delete().eq('user_id', user_id)
      await adminClient.from('user_roles').delete().eq('user_id', user_id)
      await adminClient.from('tenant_members').delete().eq('user_id', user_id)
      await adminClient.from('profiles').delete().eq('id', user_id)
      const { error } = await adminClient.auth.admin.deleteUser(user_id)
      if (error) return json({ error: error.message }, 400)
      return json({ success: true })
    }

    if (action === 'reset_password') {
      const { user_id, new_password, mirror_to_linked_store } = body
      if (!user_id || !new_password || new_password.length < 6) {
        return json({ error: 'user_id e nova senha (mínimo 6 caracteres) obrigatórios' }, 400)
      }
      const { error } = await adminClient.auth.admin.updateUserById(user_id, { password: new_password })
      if (error) return json({ error: error.message }, 400)

      let mirroredToPartner = false
      if (mirror_to_linked_store === true) {
        try {
          const { data: mem } = await adminClient
            .from('tenant_members')
            .select('tenant_id, email, tenants(slug)')
            .eq('user_id', user_id)
            .limit(1)
            .maybeSingle()
          const rawTenant = mem?.tenants as any
          const tenantObj = Array.isArray(rawTenant) ? rawTenant[0] : rawTenant
          const partnerSlug = getLinkedPartnerSlug(tenantObj?.slug)
          if (partnerSlug) {
            let contact = String(mem?.email || '').trim().toLowerCase()
            if (!contact || contact.endsWith('@login.izyfood.internal')) {
              const { data: prof } = await adminClient
                .from('profiles')
                .select('email')
                .eq('id', user_id)
                .maybeSingle()
              contact = String(prof?.email || '').trim().toLowerCase()
            }
            if (contact && !contact.endsWith('@login.izyfood.internal')) {
              const { data: partnerTenant } = await adminClient
                .from('tenants')
                .select('id')
                .ilike('slug', partnerSlug)
                .eq('active', true)
                .maybeSingle()
              if (partnerTenant?.id) {
                const exactEmail = contact.replace(/[\\%_]/g, v => '\\' + v)
                let { data: partnerMem } = await adminClient
                  .from('tenant_members')
                  .select('user_id')
                  .eq('tenant_id', partnerTenant.id)
                  .ilike('email', exactEmail)
                  .limit(1)
                  .maybeSingle()
                if (!partnerMem?.user_id) {
                  const { data: partnerMembers } = await adminClient
                    .from('tenant_members')
                    .select('user_id')
                    .eq('tenant_id', partnerTenant.id)
                  const partnerIds = (partnerMembers || []).map((m: any) => m.user_id).filter(Boolean)
                  if (partnerIds.length > 0) {
                    const { data: pProf } = await adminClient
                      .from('profiles')
                      .select('id')
                      .in('id', partnerIds)
                      .ilike('email', exactEmail)
                      .limit(1)
                      .maybeSingle()
                    if (pProf?.id) partnerMem = { user_id: pProf.id }
                  }
                }
                if (partnerMem?.user_id) {
                  const { error: pErr } = await adminClient.auth.admin.updateUserById(partnerMem.user_id, {
                    password: new_password,
                  })
                  mirroredToPartner = !pErr
                }
              }
            }
          }
        } catch {
          // Best-effort mirror; keep primary password reset successful
        }
      }

      return json({ success: true, mirroredToPartner })
    }

    if (action === 'delete_tenant') {
      const { tenant_id } = body
      if (!tenant_id) return json({ error: 'tenant_id required' }, 400)

      // Collect all users linked to this tenant via tenant_members or auth metadata
      const candidateUserIds = new Set<string>()
      const { data: members } = await adminClient
        .from('tenant_members')
        .select('user_id')
        .eq('tenant_id', tenant_id)
      ;(members || []).forEach((m: any) => {
        if (m.user_id) candidateUserIds.add(m.user_id)
      })

      try {
        const { data: { users: authUsers } } = await adminClient.auth.admin.listUsers({ perPage: 1000 })
        ;(authUsers || []).forEach((au: any) => {
          if (au?.user_metadata?.tenant_id === tenant_id) {
            candidateUserIds.add(au.id)
          }
        })
      } catch {}

      for (const uid of candidateUserIds) {
        // Never delete a superadmin account; only unlink their tenant_members entry for this tenant
        const { data: saRole } = await adminClient
          .from('user_roles')
          .select('role')
          .eq('user_id', uid)
          .eq('role', 'superadmin')
          .maybeSingle()

        if (saRole) {
          await adminClient.from('tenant_members').delete().eq('user_id', uid).eq('tenant_id', tenant_id)
          continue
        }

        // Check if user belongs to another tenant
        const { data: otherTenants } = await adminClient
          .from('tenant_members')
          .select('tenant_id')
          .eq('user_id', uid)
          .neq('tenant_id', tenant_id)

        if (otherTenants && otherTenants.length > 0) {
          await adminClient.from('tenant_members').delete().eq('user_id', uid).eq('tenant_id', tenant_id)
        } else {
          await adminClient.from('attendant_permissions').delete().eq('user_id', uid)
          await adminClient.from('user_roles').delete().eq('user_id', uid)
          await adminClient.from('tenant_members').delete().eq('user_id', uid)
          await adminClient.from('profiles').delete().eq('id', uid)
          await adminClient.auth.admin.deleteUser(uid)
        }
      }

      // Manual cascade delete of tenant data
      const tables = [
        'audit_logs', 'cash_movements', 'commission_records', 'print_jobs', 'store_tables',
        'sales', 'orders', 'product_note_options', 'products', 'categories', 'customers', 'suppliers',
        'printer_configs', 'cash_registers', 'store_settings', 'payment_intents', 'tenant_plans',
        'attendant_permissions', 'coupons', 'tenant_members'
      ]

      for (const table of tables) {
        await adminClient.from(table).delete().eq('tenant_id', tenant_id)
      }

      const { error } = await adminClient.from('tenants').delete().eq('id', tenant_id)
      if (error) return json({ error: error.message }, 400)
      return json({ success: true })
    }

    return json({ error: 'Invalid action' }, 400)
  } catch (err: any) {
    return json({ error: err.message }, 500)
  }
})
