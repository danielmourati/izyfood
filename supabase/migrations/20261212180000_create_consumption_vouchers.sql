-- Módulo de Fichas de Consumação (inicialmente para o tenant /piauai)
CREATE TABLE IF NOT EXISTS public.consumption_vouchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL,
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  sale_id uuid,
  product_id uuid,
  product_name text NOT NULL,
  unit_price numeric(10, 2) NOT NULL DEFAULT 0,
  code text NOT NULL,
  sequence_number integer NOT NULL,
  batch_item_total integer NOT NULL,
  status text NOT NULL DEFAULT 'emitida' CHECK (status IN ('emitida', 'consumida', 'cancelada')),
  issued_by uuid,
  issued_by_name text,
  issued_at timestamptz NOT NULL DEFAULT now(),
  redeemed_at timestamptz,
  reprint_count integer NOT NULL DEFAULT 0,
  expires_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_consumption_vouchers_tenant_code
  ON public.consumption_vouchers (tenant_id, code);

CREATE INDEX IF NOT EXISTS idx_consumption_vouchers_tenant_issued
  ON public.consumption_vouchers (tenant_id, issued_at DESC);

CREATE INDEX IF NOT EXISTS idx_consumption_vouchers_tenant_batch
  ON public.consumption_vouchers (tenant_id, batch_id);

GRANT SELECT, INSERT, UPDATE ON public.consumption_vouchers TO authenticated;
GRANT ALL ON public.consumption_vouchers TO service_role;

ALTER TABLE public.consumption_vouchers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Tenant members can view consumption vouchers" ON public.consumption_vouchers;
CREATE POLICY "Tenant members can view consumption vouchers"
  ON public.consumption_vouchers FOR SELECT TO authenticated
  USING (tenant_id = public.get_user_tenant_id());

DROP POLICY IF EXISTS "Tenant members can create consumption vouchers" ON public.consumption_vouchers;
CREATE POLICY "Tenant members can create consumption vouchers"
  ON public.consumption_vouchers FOR INSERT TO authenticated
  WITH CHECK (tenant_id = public.get_user_tenant_id());

DROP POLICY IF EXISTS "Tenant members can update consumption vouchers" ON public.consumption_vouchers;
CREATE POLICY "Tenant members can update consumption vouchers"
  ON public.consumption_vouchers FOR UPDATE TO authenticated
  USING (tenant_id = public.get_user_tenant_id())
  WITH CHECK (tenant_id = public.get_user_tenant_id());
