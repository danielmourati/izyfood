-- Synchronize credentials between linked Oásis stores (pizzaria-oasis <-> churrascaria-oasis)
-- and harden resolve_tenant_login for legacy rows with blank/null tenant_members.email.

-- 1. Harden resolve_tenant_login (case-insensitive slug + profiles.email fallback)
CREATE OR REPLACE FUNCTION public.resolve_tenant_login(_slug text, _email text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT COALESCE((
    SELECT tm.login_email
    FROM public.tenant_members tm
    JOIN public.tenants t ON t.id = tm.tenant_id
    LEFT JOIN public.profiles p ON p.id = tm.user_id
    WHERE lower(t.slug) = lower(trim(_slug))
      AND lower(COALESCE(NULLIF(trim(tm.email), ''), trim(p.email))) = lower(trim(_email))
      AND tm.login_email IS NOT NULL
    LIMIT 1
  ), lower(trim(_email)));
$$;

GRANT EXECUTE ON FUNCTION public.resolve_tenant_login(text, text) TO anon, authenticated;

-- 2. Backfill blank/null tenant_members.email from profiles.email for linked Oásis stores
UPDATE public.tenant_members tm
SET email = lower(trim(p.email))
FROM public.tenants t, public.profiles p
WHERE t.id = tm.tenant_id
  AND p.id = tm.user_id
  AND lower(t.slug) IN ('pizzaria-oasis', 'churrascaria-oasis')
  AND NULLIF(trim(tm.email), '') IS NULL
  AND NULLIF(trim(p.email), '') IS NOT NULL
  AND lower(trim(p.email)) NOT LIKE '%@login.izyfood.internal';

-- 3. Admin / service_role RPC to sync password hashes and missing attendant_permissions
CREATE OR REPLACE FUNCTION public.sync_linked_store_passwords(
  _source_tenant_id uuid,
  _target_tenant_id uuid,
  _overwrite_existing boolean DEFAULT false
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_src_slug text;
  v_dst_slug text;
  v_is_allowed boolean := false;
  v_updated integer := 0;
  v_rec record;
BEGIN
  IF auth.role() = 'service_role' THEN
    v_is_allowed := true;
  ELSIF public.has_role(auth.uid(), 'superadmin') THEN
    v_is_allowed := true;
  ELSIF public.has_role(auth.uid(), 'admin') AND EXISTS (
    SELECT 1 FROM public.tenant_members
    WHERE user_id = auth.uid()
      AND tenant_id IN (_source_tenant_id, _target_tenant_id)
  ) THEN
    v_is_allowed := true;
  END IF;

  IF NOT v_is_allowed THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  SELECT lower(slug) INTO v_src_slug FROM public.tenants WHERE id = _source_tenant_id;
  SELECT lower(slug) INTO v_dst_slug FROM public.tenants WHERE id = _target_tenant_id;

  IF NOT (
    (v_src_slug = 'pizzaria-oasis' AND v_dst_slug = 'churrascaria-oasis')
    OR (v_src_slug = 'churrascaria-oasis' AND v_dst_slug = 'pizzaria-oasis')
  ) THEN
    RAISE EXCEPTION 'Lojas não vinculadas';
  END IF;

  FOR v_rec IN
    SELECT
      src_tm.user_id AS src_user_id,
      dst_tm.user_id AS dst_user_id,
      src_u.encrypted_password AS src_pw,
      dst_u.encrypted_password AS dst_pw,
      dst_u.last_sign_in_at AS dst_last_sign_in
    FROM public.tenant_members src_tm
    LEFT JOIN public.profiles src_p ON src_p.id = src_tm.user_id
    JOIN auth.users src_u ON src_u.id = src_tm.user_id
    JOIN public.tenant_members dst_tm ON dst_tm.tenant_id = _target_tenant_id
    LEFT JOIN public.profiles dst_p ON dst_p.id = dst_tm.user_id
    JOIN auth.users dst_u ON dst_u.id = dst_tm.user_id
    WHERE src_tm.tenant_id = _source_tenant_id
      AND lower(COALESCE(NULLIF(trim(src_tm.email), ''), trim(src_p.email))) IS NOT NULL
      AND lower(COALESCE(NULLIF(trim(src_tm.email), ''), trim(src_p.email))) NOT LIKE '%@login.izyfood.internal'
      AND lower(COALESCE(NULLIF(trim(src_tm.email), ''), trim(src_p.email)))
        = lower(COALESCE(NULLIF(trim(dst_tm.email), ''), trim(dst_p.email)))
      AND NOT EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.user_id = src_tm.user_id AND ur.role = 'superadmin'
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.user_id = dst_tm.user_id AND ur.role = 'superadmin'
      )
  LOOP
    IF (_overwrite_existing OR v_rec.dst_last_sign_in IS NULL)
       AND v_rec.src_pw IS NOT NULL
       AND v_rec.src_pw <> ''
       AND v_rec.src_pw IS DISTINCT FROM v_rec.dst_pw THEN
      UPDATE auth.users
      SET encrypted_password = v_rec.src_pw,
          updated_at = now()
      WHERE id = v_rec.dst_user_id;
      v_updated := v_updated + 1;
    END IF;

    INSERT INTO public.attendant_permissions (
      user_id, tenant_id,
      apply_discounts, cancel_orders, close_cash_register, edit_prices,
      manage_cash, manage_categories, manage_coupons, manage_customers,
      manage_deliveries, manage_printers, manage_products, manage_stock,
      manage_suppliers, manage_tables, open_cash_register, remove_order_items,
      use_counter, view_cash_register, view_orders_history, view_reports
    )
    SELECT
      v_rec.dst_user_id, _target_tenant_id,
      ap.apply_discounts, ap.cancel_orders, ap.close_cash_register, ap.edit_prices,
      ap.manage_cash, ap.manage_categories, ap.manage_coupons, ap.manage_customers,
      ap.manage_deliveries, ap.manage_printers, ap.manage_products, ap.manage_stock,
      ap.manage_suppliers, ap.manage_tables, ap.open_cash_register, ap.remove_order_items,
      ap.use_counter, ap.view_cash_register, ap.view_orders_history, ap.view_reports
    FROM public.attendant_permissions ap
    WHERE ap.user_id = v_rec.src_user_id
      AND ap.tenant_id = _source_tenant_id
    ON CONFLICT (user_id, tenant_id) DO NOTHING;
  END LOOP;

  RETURN v_updated;
END;
$$;

GRANT EXECUTE ON FUNCTION public.sync_linked_store_passwords(uuid, uuid, boolean) TO authenticated, service_role;

-- 4. Self-service RPC allowing a logged-in user to copy their password hash to a never-signed-in partner account
CREATE OR REPLACE FUNCTION public.sync_my_linked_store_password(_target_slug text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_caller_id uuid := auth.uid();
  v_clean_target text := lower(trim(_target_slug));
  v_src_tenant_id uuid;
  v_src_slug text;
  v_contact text;
  v_dst_tenant_id uuid;
  v_dst_user_id uuid;
  v_dst_last_sign_in timestamptz;
  v_src_pw text;
BEGIN
  IF v_caller_id IS NULL THEN
    RETURN false;
  END IF;

  IF public.has_role(v_caller_id, 'superadmin') THEN
    RETURN false;
  END IF;

  SELECT
    tm.tenant_id,
    lower(t.slug),
    lower(COALESCE(NULLIF(trim(tm.email), ''), trim(p.email)))
  INTO v_src_tenant_id, v_src_slug, v_contact
  FROM public.tenant_members tm
  JOIN public.tenants t ON t.id = tm.tenant_id
  LEFT JOIN public.profiles p ON p.id = tm.user_id
  WHERE tm.user_id = v_caller_id
    AND t.active = true
  ORDER BY tm.created_at
  LIMIT 1;

  IF v_src_tenant_id IS NULL OR v_contact IS NULL OR v_contact = '' OR v_contact LIKE '%@login.izyfood.internal' THEN
    RETURN false;
  END IF;

  IF NOT (
    (v_src_slug = 'pizzaria-oasis' AND v_clean_target = 'churrascaria-oasis')
    OR (v_src_slug = 'churrascaria-oasis' AND v_clean_target = 'pizzaria-oasis')
  ) THEN
    RETURN false;
  END IF;

  SELECT id INTO v_dst_tenant_id
  FROM public.tenants
  WHERE lower(slug) = v_clean_target
    AND active = true
  LIMIT 1;

  IF v_dst_tenant_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT dst_tm.user_id, dst_u.last_sign_in_at
  INTO v_dst_user_id, v_dst_last_sign_in
  FROM public.tenant_members dst_tm
  LEFT JOIN public.profiles dst_p ON dst_p.id = dst_tm.user_id
  JOIN auth.users dst_u ON dst_u.id = dst_tm.user_id
  WHERE dst_tm.tenant_id = v_dst_tenant_id
    AND lower(COALESCE(NULLIF(trim(dst_tm.email), ''), trim(dst_p.email))) = v_contact
    AND NOT EXISTS (
      SELECT 1 FROM public.user_roles ur
      WHERE ur.user_id = dst_tm.user_id AND ur.role = 'superadmin'
    )
  LIMIT 1;

  IF v_dst_user_id IS NULL OR v_dst_last_sign_in IS NOT NULL THEN
    RETURN false;
  END IF;

  SELECT encrypted_password INTO v_src_pw
  FROM auth.users
  WHERE id = v_caller_id;

  IF v_src_pw IS NULL OR v_src_pw = '' THEN
    RETURN false;
  END IF;

  UPDATE auth.users
  SET encrypted_password = v_src_pw,
      updated_at = now()
  WHERE id = v_dst_user_id;

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.sync_my_linked_store_password(text) TO authenticated;

-- 5. One-time immediate repair for already-synced accounts between pizzaria-oasis and churrascaria-oasis
DO $$
DECLARE
  v_pizzaria_id uuid;
  v_churrascaria_id uuid;
  v_pair record;
  v_src_user_id uuid;
  v_src_tenant_id uuid;
  v_dst_user_id uuid;
  v_dst_tenant_id uuid;
  v_src_pw text;
  v_dst_pw text;
BEGIN
  SELECT id INTO v_pizzaria_id FROM public.tenants WHERE lower(slug) = 'pizzaria-oasis' LIMIT 1;
  SELECT id INTO v_churrascaria_id FROM public.tenants WHERE lower(slug) = 'churrascaria-oasis' LIMIT 1;

  IF v_pizzaria_id IS NULL OR v_churrascaria_id IS NULL THEN
    RETURN;
  END IF;

  FOR v_pair IN
    SELECT
      p_tm.user_id AS p_user_id,
      p_u.encrypted_password AS p_pw,
      p_u.last_sign_in_at AS p_last_sign_in,
      p_u.created_at AS p_created_at,
      c_tm.user_id AS c_user_id,
      c_u.encrypted_password AS c_pw,
      c_u.last_sign_in_at AS c_last_sign_in,
      c_u.created_at AS c_created_at
    FROM public.tenant_members p_tm
    LEFT JOIN public.profiles p_p ON p_p.id = p_tm.user_id
    JOIN auth.users p_u ON p_u.id = p_tm.user_id
    JOIN public.tenant_members c_tm ON c_tm.tenant_id = v_churrascaria_id
    LEFT JOIN public.profiles c_p ON c_p.id = c_tm.user_id
    JOIN auth.users c_u ON c_u.id = c_tm.user_id
    WHERE p_tm.tenant_id = v_pizzaria_id
      AND lower(COALESCE(NULLIF(trim(p_tm.email), ''), trim(p_p.email))) IS NOT NULL
      AND lower(COALESCE(NULLIF(trim(p_tm.email), ''), trim(p_p.email))) NOT LIKE '%@login.izyfood.internal'
      AND lower(COALESCE(NULLIF(trim(p_tm.email), ''), trim(p_p.email)))
        = lower(COALESCE(NULLIF(trim(c_tm.email), ''), trim(c_p.email)))
      AND NOT EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.user_id IN (p_tm.user_id, c_tm.user_id) AND ur.role = 'superadmin'
      )
  LOOP
    v_src_user_id := NULL;

    IF v_pair.p_last_sign_in IS NOT NULL AND v_pair.c_last_sign_in IS NULL THEN
      v_src_user_id := v_pair.p_user_id;
      v_src_tenant_id := v_pizzaria_id;
      v_dst_user_id := v_pair.c_user_id;
      v_dst_tenant_id := v_churrascaria_id;
      v_src_pw := v_pair.p_pw;
      v_dst_pw := v_pair.c_pw;
    ELSIF v_pair.c_last_sign_in IS NOT NULL AND v_pair.p_last_sign_in IS NULL THEN
      v_src_user_id := v_pair.c_user_id;
      v_src_tenant_id := v_churrascaria_id;
      v_dst_user_id := v_pair.p_user_id;
      v_dst_tenant_id := v_pizzaria_id;
      v_src_pw := v_pair.c_pw;
      v_dst_pw := v_pair.p_pw;
    ELSIF v_pair.p_last_sign_in IS NULL AND v_pair.c_last_sign_in IS NULL THEN
      IF v_pair.p_created_at <= v_pair.c_created_at THEN
        v_src_user_id := v_pair.p_user_id;
        v_src_tenant_id := v_pizzaria_id;
        v_dst_user_id := v_pair.c_user_id;
        v_dst_tenant_id := v_churrascaria_id;
        v_src_pw := v_pair.p_pw;
        v_dst_pw := v_pair.c_pw;
      ELSE
        v_src_user_id := v_pair.c_user_id;
        v_src_tenant_id := v_churrascaria_id;
        v_dst_user_id := v_pair.p_user_id;
        v_dst_tenant_id := v_pizzaria_id;
        v_src_pw := v_pair.c_pw;
        v_dst_pw := v_pair.p_pw;
      END IF;
    END IF;

    IF v_src_user_id IS NOT NULL THEN
      IF v_src_pw IS NOT NULL AND v_src_pw <> '' AND v_src_pw IS DISTINCT FROM v_dst_pw THEN
        UPDATE auth.users
        SET encrypted_password = v_src_pw,
            updated_at = now()
        WHERE id = v_dst_user_id;
      END IF;

      INSERT INTO public.attendant_permissions (
        user_id, tenant_id,
        apply_discounts, cancel_orders, close_cash_register, edit_prices,
        manage_cash, manage_categories, manage_coupons, manage_customers,
        manage_deliveries, manage_printers, manage_products, manage_stock,
        manage_suppliers, manage_tables, open_cash_register, remove_order_items,
        use_counter, view_cash_register, view_orders_history, view_reports
      )
      SELECT
        v_dst_user_id, v_dst_tenant_id,
        ap.apply_discounts, ap.cancel_orders, ap.close_cash_register, ap.edit_prices,
        ap.manage_cash, ap.manage_categories, ap.manage_coupons, ap.manage_customers,
        ap.manage_deliveries, ap.manage_printers, ap.manage_products, ap.manage_stock,
        ap.manage_suppliers, ap.manage_tables, ap.open_cash_register, ap.remove_order_items,
        ap.use_counter, ap.view_cash_register, ap.view_orders_history, ap.view_reports
      FROM public.attendant_permissions ap
      WHERE ap.user_id = v_src_user_id
        AND ap.tenant_id = v_src_tenant_id
      ON CONFLICT (user_id, tenant_id) DO NOTHING;
    END IF;
  END LOOP;
END $$;
