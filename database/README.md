# 🗄️ Base de datos (Supabase / PostgreSQL)

| Archivo / carpeta | Qué es |
| :--- | :--- |
| `schema.sql` | Esquema base del prototipo (alojamientos, reservas, eventos_log, favoritos, perfiles, RLS). Solo para un proyecto **nuevo**. |
| `migrations/` | Evolución del modelo, en orden cronológico (el nombre empieza con la fecha). |
| `verify_alojamientos_v2.sql` | Verificación de solo lectura de las tablas v2 (Outbox, inventario, idempotencia). |
| `verify_normalizacion_3fn.sql` | Verificación de solo lectura de la normalización 3FN. |
| `architecture/alojamientos-master-schema.sql` | **Diseño** de la arquitectura objetivo con 7 microservicios, cada uno con su base (`ms_catalog`, `ms_inventory`, `ms_orders`…). No está aplicado. |

## Tablas que sostienen la integración

| Tabla | Para qué | Patrón de la teoría |
| :--- | :--- | :--- |
| `integracion_outbox` | Eventos de stock pendientes de enviar a Booking | Transactional Outbox (EDA) |
| `eventos_log` | Registro histórico de eventos del flujo `/api/v1` (ej. `ReservaRealizadaEvent`) | Event log |
| `integracion_idempotencia` | Guarda la `Idempotency-Key` y la respuesta original | Idempotent Receiver |
| `tipos_habitacion`, `inventario_diario`, `cotizaciones_alojamiento` | Inventario por noche y precio congelado 30 min | Servicio de inventario/pricing |
| `clientes_integracion` | Huéspedes sincronizados con Booking | Canonical Data Model |
| `proveedores_alojamiento`, `catalogo_servicios`, `alojamiento_servicios`, `alojamiento_imagenes` | Modelo normalizado 3FN | Normalización |

## Orden de las migraciones

1. `20261007_contract_alignment.sql`
2. `20261008_auth_and_rls.sql`
3. `20261009_rename_alojamientos_imagenes.sql`
4. `20261010_render_schema_cache.sql`
5. `20261011_booking_admin_schema.sql`
6. `20261012_reservas_payment_method.sql`
7. `20261013_atomic_booking_availability.sql`
8. `20261028_integration_contract_v2.sql`
9. `202611080001_alojamientos_v2_core.sql` ← Outbox, inventario diario, idempotencia
10. `202612100001_create_favoritos.sql`
11. `202612110001_booking_guest_sync_checkin.sql`
12. `202612120001_unified_marketplace_inventory.sql` ← web y Booking comparten el mismo inventario
13. `202612130001_harden_booking_cancellation.sql`
14. `202612140001_room_checkout_housekeeping.sql`
15. `202612150001_room_types_beds.sql`
16. `202612160001_admin_cancellation_policy.sql`
17. `202612170001_perfiles_usuario_cedula.sql`
18. **`202612180001_normalizacion_3fn.sql`** ← completa la 3FN pendiente del Reto 2
19. **`202612190001_outbox_resiliencia.sql`** ← jitter, límite de 20 intentos y dead-letter de la Outbox (Semana 15)
20. **`202612200001_etl_tarifas.sql`** ← tablas propias del pipeline ETL: ejecuciones, tarifas canónicas y dead-letter (Semana 14)

**Nunca vuelvas a ejecutar una migración que ya aplicaste** (salvo la 18, la 19
y la 20, que son idempotentes). El despliegue no ejecuta SQL: se aplica a mano en
Supabase → SQL Editor.

## Cómo aplicar la normalización 3FN (paso a paso)

1. Entra a <https://supabase.com> → tu proyecto → **SQL Editor** → **New query**.
2. Abre en VS Code `database/migrations/202612180001_normalizacion_3fn.sql`,
   copia todo (Ctrl+A, Ctrl+C) y pégalo en Supabase.
3. Pulsa **Run**. Debe terminar sin errores rojos.
4. Abre otra consulta, pega `database/verify_normalizacion_3fn.sql` y pulsa **Run**.
   Debes ver 4 tablas, 1 restricción y `diferencias_servicios = 0`,
   `diferencias_imagenes = 0`.

No hace falta cambiar ni volver a desplegar el backend: la migración no borra
columnas y un trigger mantiene las tablas nuevas al día cada vez que el
backend crea o edita un alojamiento.

## Dead-letter de la Outbox (migración 19)

Un evento de stock que falla 20 veces deja de reintentarse y queda en
**dead-letter** para que no se reintente para siempre. El backend revisa cada
minuto y, si hay alguno, escribe en los logs `ALERTA DLQ: N evento(s)...`.

**Ver qué hay en la dead-letter** (Supabase → SQL Editor):
```sql
SELECT * FROM public.v_outbox_dead_letter;
```

**Volver a encolar un evento**, solo después de corregir la causa del fallo
(el motivo queda registrado en `eventos_log`):
```sql
SELECT public.requeue_alojamiento_stock_dead_letter(
  'ID-DEL-EVENTO',
  'Qué se corrigió antes de reprocesar'
);
```
