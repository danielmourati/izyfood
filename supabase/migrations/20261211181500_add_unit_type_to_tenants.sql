-- Add unit_type (matriz / filial) to tenants table
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS unit_type TEXT
  CHECK (unit_type IS NULL OR unit_type IN ('matriz', 'filial'));
