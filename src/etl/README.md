# 🔄 Pipeline ETL de tarifas (Semana 14)

Integra **dos fuentes heterogéneas** de tarifas en un **modelo canónico**,
aplica las **cinco dimensiones de calidad** de datos, aparta lo que falla en
una **dead-letter**, carga con **upsert** (seguro de repetir) y publica el
evento **`pipeline.completado`**.

```text
 API pública del catálogo ──┐                          ┌─► etl_tarifas_canonicas (upsert)
 GET /api/v1/alojamientos   ├─► TRANSFORM ─► CALIDAD ──┤
 CSV del channel manager ───┘   (canónico)   (5 dim.)  └─► etl_dead_letter + ALERTA
 data/legado/*.csv                                              │
                                                                ▼
                                     etl_ejecuciones ─► pipeline.completado (eventos_log)
```

## Archivos

| Archivo | Fase |
| :--- | :--- |
| `tarifas/modelo-canonico.ts` | Modelo canónico `TarifaCanonica` y clave natural |
| `tarifas/extraer-transformar.ts` | **Extract** (API + CSV) y **Transform** (normaliza formatos) |
| `tarifas/calidad.ts` | Reglas de las 5 dimensiones de calidad |
| `tarifas/pipeline.ts` | Orquestador: orden de fases, dead-letter, evento final |
| `tarifas/pipeline.spec.ts` | Pruebas (Jest) |
| `run-pipeline-tarifas.ts` | Punto de entrada: conecta con Supabase |
| `../../data/legado/tarifas-channel-manager.csv` | Fuente legada (con errores reales a propósito) |
| `../../database/migrations/202612200001_etl_tarifas.sql` | Tablas y vistas del pipeline |

## Decisiones de diseño

- **Extracción por API, no por base de datos:** el catálogo se lee como lo
  haría cualquier consumidor. Si cambia una columna interna, el pipeline no se
  rompe (encapsulamiento).
- **El catálogo es la fuente de verdad:** se valida primero y se usa para
  revisar la consistencia del archivo legado.
- **Precios como texto decimal** (`"49.50"`) y `NUMERIC(10,2)` en la base:
  sin errores de redondeo.
- **Idempotente:** clave natural = alojamiento + tipo de habitación + fuente.
- **El evento se publica al final:** si algo falla, la ejecución queda
  `FALLIDA` y no se anuncia nada.
- **Tablas propias:** no toca ninguna tabla que usen el backend, la app o Booking.

## Reglas de calidad

| Dimensión | Regla |
| :--- | :--- |
| Completitud | Todos los campos presentes y la línea con 6 columnas |
| Exactitud | Precio entre 1.00 y 5000.00; fecha no futura |
| Consistencia | Alojamiento y tipo existen en el catálogo; misma moneda; precio con diferencia ≤ 30 % |
| Actualidad | Exportación del legado con 30 días o menos |
| Unicidad | Una sola fila por clave natural en cada fuente |

## Cómo ejecutarlo

1. Aplica una sola vez `database/migrations/202612200001_etl_tarifas.sql` en
   Supabase → SQL Editor.
2. En la carpeta `booking-alojamiento` (usa las variables de tu `.env`):
   ```powershell
   npm run etl:tarifas
   ```

## Resultado esperado con el CSV incluido

Con el catálogo actual (11 alojamientos y 35 tipos de habitación):

```text
leídos: API 35, legado 14   cargados: 39   rechazados: 10
UNICIDAD 1 · COMPLETITUD 2 · EXACTITUD 2 · CONSISTENCIA 4 · ACTUALIDAD 1
```

| Línea | Dimensión | Motivo |
| :---: | :--- | :--- |
| 6 | Unicidad | Fila repetida de HTL-CUENCA-F0B9F678 / doble |
| 7 | Completitud | Precio vacío |
| 8 | Exactitud | Precio −85.00 |
| 9 | Exactitud | Precio 0.01 |
| 10 | Consistencia | 250.00 frente a 132.00 del catálogo (89 %) |
| 11 | Consistencia | HTL-LOJA-00000000 no existe |
| 12 | Actualidad | Exportación del 15/08/2026 |
| 13 | Consistencia | Moneda EUR; el catálogo usa USD |
| 14 | Consistencia | SUITE_PRESIDENCIAL no existe en ese hotel |
| 15 | Completitud | Línea incompleta (4 de 6 columnas) |

La regla **Actualidad** cuenta 30 días desde la fecha de exportación
(05/12/2026). Si ejecutas el pipeline después del 4 de enero de 2027, cambia
esa fecha en el CSV; si no, todas las filas se rechazarán por antigüedad.

## Ver los resultados en Supabase (SQL Editor)

```sql
SELECT * FROM etl_ejecuciones ORDER BY inicio DESC LIMIT 5;  -- métricas
SELECT * FROM v_etl_dead_letter_ultima;                       -- rechazos y motivos
SELECT * FROM v_etl_tarifas_comparadas;                       -- catálogo vs legado
SELECT * FROM eventos_log WHERE tipo_evento = 'PipelineCompletadoEvent'
ORDER BY creado_en DESC LIMIT 1;                              -- evento publicado
```

Ejecuta `npm run etl:tarifas` dos veces: `etl_tarifas_canonicas` seguirá con
39 filas, lo que demuestra que la carga es idempotente.
