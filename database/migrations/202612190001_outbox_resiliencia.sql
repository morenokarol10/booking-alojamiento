-- =====================================================================
-- Resiliencia de la Outbox de stock (Semana 15: Retry + DLQ)
-- =====================================================================
-- Antes de esta migración:
--   * Los reintentos usaban backoff exponencial (2, 4, 8 ... hasta 300 s)
--     pero SIN jitter: muchos eventos fallidos al mismo tiempo se
--     reintentaban en el mismo instante (efecto manada).
--   * Un evento que fallaba siempre se reintentaba para siempre: no había
--     límite ni dead-letter, y nadie se enteraba.
--
-- Después de esta migración:
--   1. Jitter: cada espera se multiplica por un factor aleatorio entre
--      0.5 y 1.0, para que los reintentos no lleguen sincronizados.
--   2. Dead-letter: al llegar a 20 intentos fallidos el evento se marca
--      con dead_lettered_at y deja de reintentarse (no bloquea a los demás).
--   3. Monitoreo: count_alojamiento_stock_dead_letter() devuelve cuántos
--      hay; el backend lo consulta cada minuto y escribe una ALERTA en los
--      logs si el número es mayor que cero.
--   4. Inspección: la vista v_outbox_dead_letter muestra cada evento con
--      su último error.
--   5. Reprocesamiento manual y auditado:
--      requeue_alojamiento_stock_dead_letter(id, motivo) lo devuelve a la
--      cola y deja constancia en eventos_log. Nunca es automático: primero
--      hay que corregir la causa del fallo.
--
-- No cambia los nombres ni los parámetros de las funciones que ya usa el
-- backend, así que se puede aplicar antes o después de desplegar el código.
-- Es idempotente: se puede ejecutar más de una vez.
--
-- Cómo aplicar: Supabase → SQL Editor → pegar este archivo → Run.
-- =====================================================================

BEGIN;

-- 1. Columna de dead-letter -------------------------------------------
ALTER TABLE public.integracion_outbox
  ADD COLUMN IF NOT EXISTS dead_lettered_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS integracion_outbox_dead_letter_idx
  ON public.integracion_outbox (dead_lettered_at)
  WHERE dead_lettered_at IS NOT NULL;

-- 2. Reclamar eventos: ignora los que ya están en dead-letter -----------
CREATE OR REPLACE FUNCTION public.claim_alojamiento_stock_outbox(
  p_limit INTEGER DEFAULT 10
)
RETURNS SETOF public.integracion_outbox
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN QUERY
  WITH candidates AS (
    SELECT id
    FROM public.integracion_outbox
    WHERE type = 'alojamiento.stock.actualizado'
      AND delivered_at IS NULL
      AND dead_lettered_at IS NULL
      AND (locked_until IS NULL OR locked_until <= now())
    ORDER BY sequence
    FOR UPDATE SKIP LOCKED
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 10), 1), 100)
  )
  UPDATE public.integracion_outbox AS events
  SET attempts = events.attempts + 1,
      locked_until = now() + INTERVAL '60 seconds'
  WHERE events.id IN (SELECT id FROM candidates)
  RETURNING events.*;
END;
$$;

-- 3. Terminar un intento: backoff con jitter y dead-letter ----------------
CREATE OR REPLACE FUNCTION public.finish_alojamiento_stock_outbox(
  p_outbox_id UUID,
  p_success BOOLEAN,
  p_error TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  -- Con backoff de hasta 300 s, 20 intentos son aprox. 1 hora de fallos
  -- reales. Mientras el Circuit Breaker está abierto no se reclaman
  -- eventos, así que una caída larga de Booking no consume estos intentos.
  c_max_attempts CONSTANT INTEGER := 20;
BEGIN
  UPDATE public.integracion_outbox
  SET delivered_at = CASE WHEN p_success THEN now() ELSE NULL END,
      dead_lettered_at = CASE
        WHEN NOT p_success AND attempts >= c_max_attempts THEN now()
        ELSE NULL
      END,
      locked_until = CASE
        WHEN p_success OR attempts >= c_max_attempts THEN NULL
        ELSE now() + make_interval(
          secs => LEAST(POWER(2, attempts), 300) * (0.5 + random() * 0.5)
        )
      END,
      last_error = CASE
        WHEN p_success THEN NULL
        ELSE LEFT(COALESCE(p_error, 'Stock delivery failed.'), 500)
      END
  WHERE id = p_outbox_id
    AND type = 'alojamiento.stock.actualizado'
    AND delivered_at IS NULL;
  RETURN FOUND;
END;
$$;

-- 4. Monitoreo: cuántos eventos hay en dead-letter ----------------------
CREATE OR REPLACE FUNCTION public.count_alojamiento_stock_dead_letter()
RETURNS INTEGER
LANGUAGE SQL
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT COUNT(*)::INTEGER
  FROM public.integracion_outbox
  WHERE type = 'alojamiento.stock.actualizado'
    AND delivered_at IS NULL
    AND dead_lettered_at IS NOT NULL;
$$;

-- 5. Inspección: vista de la dead-letter --------------------------------
CREATE OR REPLACE VIEW public.v_outbox_dead_letter
WITH (security_invoker = true) AS
SELECT
  id,
  sequence,
  subject,
  correlation_id,
  data,
  attempts,
  last_error,
  dead_lettered_at,
  created_at
FROM public.integracion_outbox
WHERE type = 'alojamiento.stock.actualizado'
  AND delivered_at IS NULL
  AND dead_lettered_at IS NOT NULL
ORDER BY dead_lettered_at DESC;

-- 6. Reprocesamiento manual y auditado ----------------------------------
CREATE OR REPLACE FUNCTION public.requeue_alojamiento_stock_dead_letter(
  p_outbox_id UUID,
  p_motivo TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_motivo IS NULL OR length(btrim(p_motivo)) < 10 THEN
    RAISE EXCEPTION
      'Indica el motivo del reproceso (mínimo 10 caracteres): qué causa se corrigió.';
  END IF;

  UPDATE public.integracion_outbox
  SET dead_lettered_at = NULL,
      attempts = 0,
      locked_until = NULL,
      last_error = LEFT('Reencolado manualmente: ' || btrim(p_motivo), 500)
  WHERE id = p_outbox_id
    AND type = 'alojamiento.stock.actualizado'
    AND delivered_at IS NULL
    AND dead_lettered_at IS NOT NULL;

  IF NOT FOUND THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.eventos_log (tipo_evento, payload)
  VALUES (
    'OutboxDeadLetterReencoladoEvent',
    jsonb_build_object(
      'eventId', gen_random_uuid(),
      'occurredAt', now(),
      'data', jsonb_build_object(
        'outboxId', p_outbox_id,
        'motivo', btrim(p_motivo)
      )
    )
  );
  RETURN TRUE;
END;
$$;

-- 7. Permisos: solo el backend (service_role) ---------------------------
REVOKE ALL ON FUNCTION public.count_alojamiento_stock_dead_letter()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.requeue_alojamiento_stock_dead_letter(UUID, TEXT)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.v_outbox_dead_letter FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.count_alojamiento_stock_dead_letter()
  TO service_role;
GRANT EXECUTE ON FUNCTION public.requeue_alojamiento_stock_dead_letter(UUID, TEXT)
  TO service_role;
GRANT SELECT ON public.v_outbox_dead_letter TO service_role;

COMMIT;
