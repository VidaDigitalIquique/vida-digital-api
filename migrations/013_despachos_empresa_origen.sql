ALTER TABLE public.despachos_bodega
  ADD COLUMN IF NOT EXISTS empresa_origen text NULL;
