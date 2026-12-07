-- Verificación (SOLO LECTURA) de la migración 202612180001_normalizacion_3fn.sql.
-- Supabase → SQL Editor → pegar → Run. No modifica datos.

-- 1. Las 4 tablas nuevas existen (debe devolver 4 filas).
SELECT table_name
  FROM information_schema.tables
 WHERE table_schema = 'public'
   AND table_name IN ('proveedores_alojamiento', 'catalogo_servicios',
                      'alojamiento_servicios', 'alojamiento_imagenes')
 ORDER BY table_name;

-- 2. La clave foránea del proveedor existe (debe devolver 1 fila).
SELECT conname
  FROM pg_constraint
 WHERE conname = 'alojamientos_proveedor_fk';

-- 3. Los datos normalizados coinciden con las listas originales.
--    Las dos columnas "diferencias" deben ser 0.
WITH listas AS (
  SELECT a.id,
         public.normalizar_lista_texto(to_jsonb(a.*) -> 'servicios') AS servicios,
         public.normalizar_lista_texto(
           COALESCE(to_jsonb(a.*) -> 'urls_imagenes', to_jsonb(a.*) -> 'imagenes')
         ) AS imagenes
    FROM public.alojamientos a
)
SELECT
  COUNT(*) AS alojamientos,
  COUNT(*) FILTER (
    WHERE (SELECT COUNT(DISTINCT btrim(s)) FROM unnest(l.servicios) s WHERE btrim(s) <> '')
          <> (SELECT COUNT(*) FROM public.alojamiento_servicios x WHERE x.alojamiento_id = l.id)
  ) AS diferencias_servicios,
  COUNT(*) FILTER (
    WHERE (SELECT COUNT(*) FROM unnest(l.imagenes) u WHERE btrim(u) <> '')
          <> (SELECT COUNT(*) FROM public.alojamiento_imagenes i WHERE i.alojamiento_id = l.id)
  ) AS diferencias_imagenes
FROM listas l;

-- 4. Vista de ejemplo del modelo normalizado.
SELECT * FROM public.v_alojamientos_normalizado LIMIT 5;
