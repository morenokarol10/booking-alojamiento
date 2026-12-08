-- =====================================================================
-- Tablas del pipeline ETL de tarifas (Semana 14)
-- =====================================================================
-- El pipeline (src/etl/) extrae el catálogo por la API pública y un CSV
-- legado, valida la calidad y carga aquí. Son tablas PROPIAS del pipeline:
-- no modifica ninguna tabla que usen el backend, la app o Booking.
--
--   etl_ejecuciones ........ una fila por ejecución, con sus métricas
--   etl_tarifas_canonicas .. modelo canónico; clave natural = alojamiento +
--                            tipo de habitación + fuente (upsert idempotente)
--   etl_dead_letter ........ registros rechazados con dimensión y motivo
--
-- Solo el backend/pipeline (service_role) puede leer y escribir.
-- Idempotente: se puede ejecutar más de una vez.
-- Cómo aplicar: Supabase → SQL Editor → pegar → Run.
-- =====================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.etl_ejecuciones (
  id UUID PRIMARY KEY,
  pipeline TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'EN_CURSO'
    CHECK (estado IN ('EN_CURSO', 'COMPLETADA', 'FALLIDA')),
  inicio TIMESTAMPTZ NOT NULL,
  fin TIMESTAMPTZ,
  leidos_api INTEGER NOT NULL DEFAULT 0 CHECK (leidos_api >= 0),
  leidos_legado INTEGER NOT NULL DEFAULT 0 CHECK (leidos_legado >= 0),
  cargados INTEGER NOT NULL DEFAULT 0 CHECK (cargados >= 0),
  rechazados INTEGER NOT NULL DEFAULT 0 CHECK (rechazados >= 0),
  por_dimension JSONB NOT NULL DEFAULT '{}'::jsonb,
  error TEXT,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS public.etl_tarifas_canonicas (
  codigo_integracion TEXT NOT NULL,
  tipo_habitacion_codigo TEXT NOT NULL,
  fuente TEXT NOT NULL
    CHECK (fuente IN ('API_CATALOGO', 'LEGADO_CHANNEL_MANAGER')),
  ciudad TEXT NOT NULL,
  precio_noche NUMERIC(10, 2) NOT NULL CHECK (precio_noche > 0),
  moneda CHAR(3) NOT NULL,
  vigente_desde DATE NOT NULL,
  ultima_ejecucion_id UUID NOT NULL REFERENCES public.etl_ejecuciones (id),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (codigo_integracion, tipo_habitacion_codigo, fuente)
);

CREATE TABLE IF NOT EXISTS public.etl_dead_letter (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ejecucion_id UUID NOT NULL REFERENCES public.etl_ejecuciones (id),
  fuente TEXT NOT NULL,
  linea INTEGER NOT NULL,
  dimension TEXT NOT NULL CHECK (
    dimension IN ('COMPLETITUD', 'EXACTITUD', 'CONSISTENCIA', 'ACTUALIDAD', 'UNICIDAD')
  ),
  motivo TEXT NOT NULL,
  registro_original JSONB NOT NULL,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS etl_dead_letter_ejecucion_idx
  ON public.etl_dead_letter (ejecucion_id);

-- Vista: rechazos de la última ejecución, para revisar a mano.
CREATE OR REPLACE VIEW public.v_etl_dead_letter_ultima
WITH (security_invoker = true) AS
SELECT d.fuente, d.linea, d.dimension, d.motivo, d.registro_original, d.creado_en
FROM public.etl_dead_letter d
WHERE d.ejecucion_id = (
  SELECT id FROM public.etl_ejecuciones
  WHERE estado = 'COMPLETADA'
  ORDER BY inicio DESC LIMIT 1
)
ORDER BY d.dimension, d.linea;

-- Vista: comparación lado a lado catálogo vs legado (dimensión consistencia).
CREATE OR REPLACE VIEW public.v_etl_tarifas_comparadas
WITH (security_invoker = true) AS
SELECT
  api.codigo_integracion,
  api.tipo_habitacion_codigo,
  api.ciudad,
  api.precio_noche AS precio_catalogo,
  legado.precio_noche AS precio_legado,
  api.moneda
FROM public.etl_tarifas_canonicas api
LEFT JOIN public.etl_tarifas_canonicas legado
  ON legado.codigo_integracion = api.codigo_integracion
 AND legado.tipo_habitacion_codigo = api.tipo_habitacion_codigo
 AND legado.fuente = 'LEGADO_CHANNEL_MANAGER'
WHERE api.fuente = 'API_CATALOGO';

ALTER TABLE public.etl_ejecuciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.etl_tarifas_canonicas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.etl_dead_letter ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.etl_ejecuciones, public.etl_tarifas_canonicas,
  public.etl_dead_letter, public.v_etl_dead_letter_ultima,
  public.v_etl_tarifas_comparadas
  FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.etl_ejecuciones, public.etl_tarifas_canonicas, public.etl_dead_letter
  TO service_role;
GRANT SELECT ON public.v_etl_dead_letter_ultima, public.v_etl_tarifas_comparadas
  TO service_role;

COMMIT;
