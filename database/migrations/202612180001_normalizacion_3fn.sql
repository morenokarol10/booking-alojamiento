-- =====================================================================
-- Normalización 3FN de proveedores, servicios e imágenes (pendiente RDA2)
-- =====================================================================
-- Problema: la tabla public.alojamientos guarda
--   * proveedor_id  UUID sin tabla de proveedores ni clave foránea,
--   * servicios     lista dentro de una columna (TEXT[] o JSON),
--   * urls_imagenes lista dentro de una columna (TEXT[] o JSON).
-- Eso incumple 1FN/3FN (valores no atómicos y entidad sin tabla propia).
--
-- Solución ADITIVA (no rompe el backend, la app móvil ni Booking):
--   1. Se crean las tablas normalizadas:
--        proveedores_alojamiento, catalogo_servicios, alojamiento_servicios,
--        alojamiento_imagenes.
--   2. Se copian los datos existentes desde las columnas de arreglos.
--   3. Un trigger mantiene sincronizadas las tablas normalizadas cada vez
--      que el backend inserta o actualiza un alojamiento. Así el código
--      actual sigue funcionando sin cambios.
--   4. Se agrega la clave foránea alojamientos.proveedor_id -> proveedores_alojamiento.
--
-- Las columnas servicios y urls_imagenes se CONSERVAN como caché de
-- lectura para no cambiar el contrato de la API. La fuente normalizada
-- son las tablas nuevas; la vista v_alojamientos_normalizado las reúne.
--
-- Nota: se usa el nombre proveedores_alojamiento porque la base de
-- Supabase ya tiene otra tabla "proveedores" (con codigo_proveedor
-- obligatorio) que no pertenece a este módulo; esa tabla no se toca.
--
-- Cómo aplicar: Supabase → SQL Editor → pegar este archivo → Run.
-- Es idempotente: se puede ejecutar más de una vez sin duplicar datos.
-- Luego ejecutar database/verify_normalizacion_3fn.sql (solo lectura).
-- =====================================================================

BEGIN;

-- 1. Proveedores de alojamiento --------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.proveedores_alojamiento (
  id UUID PRIMARY KEY,
  nombre TEXT NOT NULL DEFAULT 'Proveedor sin nombre',
  email TEXT,
  telefono TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- 2. Catálogo de servicios (cada servicio una sola vez) ---------------
CREATE TABLE IF NOT EXISTS public.catalogo_servicios (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nombre TEXT NOT NULL,
  CONSTRAINT catalogo_servicios_nombre_unique UNIQUE (nombre)
);

-- 3. Relación muchos a muchos alojamiento <-> servicio ----------------
CREATE TABLE IF NOT EXISTS public.alojamiento_servicios (
  alojamiento_id UUID NOT NULL
    REFERENCES public.alojamientos (id) ON DELETE CASCADE,
  servicio_id BIGINT NOT NULL
    REFERENCES public.catalogo_servicios (id) ON DELETE RESTRICT,
  PRIMARY KEY (alojamiento_id, servicio_id)
);

-- 4. Imágenes (una fila por imagen, con su orden) ---------------------
CREATE TABLE IF NOT EXISTS public.alojamiento_imagenes (
  alojamiento_id UUID NOT NULL
    REFERENCES public.alojamientos (id) ON DELETE CASCADE,
  orden INTEGER NOT NULL CHECK (orden >= 1),
  url TEXT NOT NULL,
  PRIMARY KEY (alojamiento_id, orden)
);

CREATE INDEX IF NOT EXISTS alojamiento_servicios_servicio_idx
  ON public.alojamiento_servicios (servicio_id);

-- 5. Funciones de copia ------------------------------------------------
-- 5a. Convierte la lista guardada en el alojamiento a TEXT[], sin importar
--     si la columna es TEXT[], JSONB (["wifi","spa"]) o texto con JSON.
--     Si un elemento es un objeto (ej. {"url": "..."}), toma su "url".
CREATE OR REPLACE FUNCTION public.normalizar_lista_texto(p_valor JSONB)
RETURNS TEXT[]
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_json JSONB := p_valor;
  v_texto TEXT;
BEGIN
  IF v_json IS NULL OR jsonb_typeof(v_json) = 'null' THEN
    RETURN '{}';
  END IF;

  IF jsonb_typeof(v_json) = 'string' THEN
    v_texto := btrim(v_json #>> '{}');
    IF v_texto = '' THEN
      RETURN '{}';
    ELSIF left(v_texto, 1) = '[' THEN
      v_json := v_texto::JSONB;            -- texto con JSON
    ELSIF left(v_texto, 1) = '{' THEN
      RETURN v_texto::TEXT[];              -- texto con formato {a,b}
    ELSE
      RETURN ARRAY[v_texto];               -- un solo valor
    END IF;
  END IF;

  IF jsonb_typeof(v_json) <> 'array' THEN
    RETURN '{}';
  END IF;

  RETURN COALESCE(
    (SELECT array_agg(
              CASE jsonb_typeof(e)
                WHEN 'object' THEN COALESCE(e ->> 'url', e ->> 'nombre', e::TEXT)
                ELSE e #>> '{}'
              END
              ORDER BY o)
       FROM jsonb_array_elements(v_json) WITH ORDINALITY AS t(e, o)
      WHERE jsonb_typeof(e) <> 'null'),
    '{}'
  );
END;
$$;

-- 5b. Copia los datos de UN alojamiento a las tablas normalizadas.
CREATE OR REPLACE FUNCTION public.sync_alojamiento_normalizado(p_alojamiento_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_fila JSONB;
  v_servicios TEXT[];
  v_imagenes TEXT[];
BEGIN
  SELECT to_jsonb(a.*)
    INTO v_fila
    FROM public.alojamientos a
   WHERE a.id = p_alojamiento_id;

  IF v_fila IS NULL THEN
    RETURN;
  END IF;

  v_servicios := public.normalizar_lista_texto(v_fila -> 'servicios');
  v_imagenes := public.normalizar_lista_texto(
    COALESCE(v_fila -> 'urls_imagenes', v_fila -> 'imagenes')
  );

  -- Servicios: alta en el catálogo y reemplazo de la relación.
  INSERT INTO public.catalogo_servicios (nombre)
  SELECT DISTINCT btrim(s)
    FROM unnest(v_servicios) AS s
   WHERE btrim(s) <> ''
  ON CONFLICT (nombre) DO NOTHING;

  DELETE FROM public.alojamiento_servicios
   WHERE alojamiento_id = p_alojamiento_id;

  INSERT INTO public.alojamiento_servicios (alojamiento_id, servicio_id)
  SELECT DISTINCT p_alojamiento_id, cs.id
    FROM unnest(v_servicios) AS s
    JOIN public.catalogo_servicios cs ON cs.nombre = btrim(s)
  ON CONFLICT DO NOTHING;

  -- Imágenes: se conservan en el mismo orden de la lista.
  DELETE FROM public.alojamiento_imagenes
   WHERE alojamiento_id = p_alojamiento_id;

  INSERT INTO public.alojamiento_imagenes (alojamiento_id, orden, url)
  SELECT p_alojamiento_id, row_number() OVER (ORDER BY t.ord)::INTEGER, btrim(t.url)
    FROM unnest(v_imagenes) WITH ORDINALITY AS t(url, ord)
   WHERE btrim(t.url) <> '';
END;
$$;

-- 6. Triggers -----------------------------------------------------------
-- 6a. ANTES de insertar/actualizar: asegura que el proveedor exista,
--     para que la clave foránea nunca bloquee al backend.
CREATE OR REPLACE FUNCTION public.trg_alojamientos_asegurar_proveedor()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.proveedores_alojamiento (id)
  VALUES (NEW.proveedor_id)
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS alojamientos_asegurar_proveedor ON public.alojamientos;
CREATE TRIGGER alojamientos_asegurar_proveedor
  BEFORE INSERT OR UPDATE OF proveedor_id ON public.alojamientos
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_alojamientos_asegurar_proveedor();

-- 6b. DESPUÉS de insertar/actualizar: sincroniza servicios e imágenes.
CREATE OR REPLACE FUNCTION public.trg_alojamientos_sync_normalizado()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.sync_alojamiento_normalizado(NEW.id);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS alojamientos_sync_normalizado ON public.alojamientos;
CREATE TRIGGER alojamientos_sync_normalizado
  AFTER INSERT OR UPDATE OF servicios, urls_imagenes ON public.alojamientos
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_alojamientos_sync_normalizado();

-- 7. Copia de los datos que ya existen ----------------------------------
INSERT INTO public.proveedores_alojamiento (id)
SELECT DISTINCT proveedor_id
  FROM public.alojamientos
 WHERE proveedor_id IS NOT NULL
ON CONFLICT (id) DO NOTHING;

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT id FROM public.alojamientos LOOP
    PERFORM public.sync_alojamiento_normalizado(r.id);
  END LOOP;
END;
$$;

-- 8. Clave foránea alojamientos.proveedor_id -> proveedores_alojamiento ------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'alojamientos_proveedor_fk'
  ) THEN
    ALTER TABLE public.alojamientos
      ADD CONSTRAINT alojamientos_proveedor_fk
      FOREIGN KEY (proveedor_id)
      REFERENCES public.proveedores_alojamiento (id)
      ON DELETE RESTRICT;
  END IF;
END;
$$;

-- 9. Vista de lectura que reúne el modelo normalizado -------------------
CREATE OR REPLACE VIEW public.v_alojamientos_normalizado
WITH (security_invoker = true) AS
SELECT
  a.id,
  a.nombre,
  a.ciudad,
  p.id AS proveedor_id,
  p.nombre AS proveedor_nombre,
  COALESCE(
    (SELECT array_agg(cs.nombre ORDER BY cs.nombre)
       FROM public.alojamiento_servicios ase
       JOIN public.catalogo_servicios cs ON cs.id = ase.servicio_id
      WHERE ase.alojamiento_id = a.id),
    '{}'
  ) AS servicios,
  COALESCE(
    (SELECT array_agg(ai.url ORDER BY ai.orden)
       FROM public.alojamiento_imagenes ai
      WHERE ai.alojamiento_id = a.id),
    '{}'
  ) AS imagenes
FROM public.alojamientos a
JOIN public.proveedores_alojamiento p ON p.id = a.proveedor_id;

-- 10. Seguridad (RLS): lectura pública igual que alojamientos ------------
ALTER TABLE public.proveedores_alojamiento ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalogo_servicios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alojamiento_servicios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alojamiento_imagenes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS catalogo_servicios_public_read ON public.catalogo_servicios;
CREATE POLICY catalogo_servicios_public_read
  ON public.catalogo_servicios FOR SELECT USING (true);

DROP POLICY IF EXISTS alojamiento_servicios_public_read ON public.alojamiento_servicios;
CREATE POLICY alojamiento_servicios_public_read
  ON public.alojamiento_servicios FOR SELECT USING (true);

DROP POLICY IF EXISTS alojamiento_imagenes_public_read ON public.alojamiento_imagenes;
CREATE POLICY alojamiento_imagenes_public_read
  ON public.alojamiento_imagenes FOR SELECT USING (true);

-- Los datos de contacto del proveedor no son públicos: solo el backend
-- (service_role, que omite RLS) los lee.
GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.proveedores_alojamiento, public.catalogo_servicios,
     public.alojamiento_servicios, public.alojamiento_imagenes
  TO service_role;
GRANT SELECT
  ON public.catalogo_servicios, public.alojamiento_servicios,
     public.alojamiento_imagenes
  TO anon, authenticated;
GRANT SELECT ON public.v_alojamientos_normalizado TO service_role;

REVOKE EXECUTE ON FUNCTION public.sync_alojamiento_normalizado(UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.normalizar_lista_texto(JSONB)
  TO service_role;

COMMIT;
