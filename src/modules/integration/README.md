# 🚌 AQUÍ ESTÁ EL BUS (ESB "de bolsillo") del sistema

> Respuesta corta para "¿dónde está el bus?":
> **en esta carpeta, `src/modules/integration/`**, más la tabla
> `public.integracion_outbox` en Supabase y el broker RabbitMQ (CloudAMQP)
> o el endpoint REST de Booking Core.

Siguiendo la teoría de la Semana 5, no se instaló un ESB comercial
(MuleSoft, WSO2…): el **patrón ESB se implementa dentro del propio código**,
como una capa intermedia que **recibe, transforma, enruta y publica eventos**.
Ninguna aplicación externa (Booking, la app móvil, el panel) toca la base de
datos directamente: todas pasan por esta capa (principio "no compartas las
bases de datos", diapositiva 11 de SOA).

## Las tres funciones del ESB y su archivo exacto

| Función del ESB (Semana 5) | Qué hace en este proyecto | Archivo |
| :--- | :--- | :--- |
| **Entrada / seguridad** | Valida `X-API-Key` (o JWT OAuth) de Booking antes de dejar pasar la petición | `integration-auth.guard.ts` |
| **Enrutamiento (routing)** | Decide el canal de salida según `STOCK_SYNC_MODE`: `rest` → Booking Core, `rabbitmq` → exchange `booking.events` | `integration-stock-sync.service.ts` (constructor y `dispatch()`) |
| **Transformación (Message Translator)** | Convierte el evento interno (camelCase, español) al formato del contrato de Booking (`item_id`, `available_units`, `date`, `reason`) | `integration-stock-sync.service.ts` (`publish()` y `publishRest()`), mappers en `../accommodations/entities/alojamiento.mapper.ts` y `../reservations/entities/reserva.mapper.ts` |
| **Orquestación (Saga)** | Crear orden → retener inventario → congelar precio → confirmar; cancelar = acción compensatoria que libera stock | `integration-order.service.ts` |

## Recorrido de un mensaje por el bus

```text
Booking (Gateway externo)
   │  POST /api/v2/alojamientos/orders/create   + X-API-Key + Idempotency-Key
   ▼
integration-auth.guard.ts        ← ¿la clave es válida?  (401 si no)
   ▼
integration-order.controller.ts  ← recibe y valida el DTO
   ▼
integration-order.service.ts     ← Saga + idempotencia (misma clave = misma respuesta)
   ▼
Supabase (una sola transacción): reserva + fila en integracion_outbox
   ▼
integration-stock-sync.service.ts  ← "despachador" que corre cada 1 s
   │   claim_alojamiento_stock_outbox (toma hasta 10 eventos)
   ├── STOCK_SYNC_MODE=rest     → POST https://booking-core-api…/api/v3/inventory/stock
   └── STOCK_SYNC_MODE=rabbitmq → exchange booking.events, routing key stock.updated
   ▼
finish_alojamiento_stock_outbox  ← marca entregado (2xx / confirmación del broker)
                                   o guarda el error para reintentar
```

Si Booking o RabbitMQ están caídos, **los eventos no se pierden**: quedan en la
Outbox con `attempts` y `last_error` y se reintentan (patrón Transactional
Outbox, garantía *at-least-once*). Por eso cada mensaje lleva `messageId` para
que el consumidor pueda deduplicar.

## Resiliencia del bus (Semana 15)

| Patrón | Qué hace aquí | Dónde está |
| :--- | :--- | :--- |
| Idempotencia | `Idempotency-Key` + hash del cuerpo guardados 24 h en `integracion_idempotencia` | `integration-order.service.ts`, migración v2 |
| Retry con backoff + jitter | Esperas de 2, 4, 8… hasta 300 s, multiplicadas por un factor aleatorio 0,5–1,0 | `finish_alojamiento_stock_outbox` (migración `202612190001`) |
| Dead-letter + alerta | A los 20 intentos el evento pasa a dead-letter; cada minuto se registra `ALERTA DLQ` si hay alguno | migración `202612190001`, `checkDeadLetters()` |
| Circuit Breaker (stock) | 5 fallos transitorios seguidos (red, timeout, 5xx, 429) lo abren 30 s; abierto, no se reclaman eventos | `integration-stock-sync.service.ts` → `bookingStockBreaker` |
| Circuit Breaker (check-in) | Igual, pero independiente: uno por destino | `../reservations/reservations.service.ts` → `bookingCheckinBreaker` |
| Bulkhead (check-in) | Máximo 3 check-in simultáneos hacia Booking y 10 en espera | `bookingCheckinBulkhead` |
| Implementación | Propia, sin librerías (equivale a Cockatiel de la Semana 15) | `src/common/resilience/` |

Un rechazo 4xx de Booking **no** abre el circuito: significa que Booking
responde y rechazó el dato, no que esté caído.

## Mapa de archivos de esta carpeta

| Archivo | Rol en la arquitectura |
| :--- | :--- |
| `integration.module.ts` | Ensambla el bus (registra controladores y servicios) |
| `integration-auth.guard.ts` | Seguridad del borde: API Key / OAuth |
| `integration-health.controller.ts` / `.service.ts` | Semáforo de salud `GET /api/v2/alojamientos/health` |
| `integration-catalog.controller.ts` / `.service.ts` | Servicio SOA de catálogo, disponibilidad y cotización |
| `integration-order.controller.ts` / `.service.ts` | Servicio SOA de órdenes (Saga + idempotencia) |
| `integration-reservation.controller.ts` | Alias `POST /api/v2/reservas` para el contrato de Booking |
| `integration-customer.controller.ts` / `.service.ts` | Sincronización de huéspedes `GET/POST /api/v2/clientes` |
| `admin-customer.controller.ts` | Vista de clientes de integración para el panel admin |
| `integration-feed.controller.ts` / `.service.ts` | Feed de eventos CloudEvents y snapshot de inventario (reconciliación) |
| `integration-stock-sync.service.ts` | **Despachador del bus**: Outbox → REST o RabbitMQ |
| `integration-problem.filter.ts` | Errores estándar `application/problem+json` (RFC 7807) |
| `integration-document-validator.ts` | Valida cédula (módulo 10), RUC y pasaporte |
| `*.dto.ts` | Contratos de entrada/salida validados con `class-validator` |
| `*.spec.ts` | Pruebas unitarias de cada pieza |

## Variables que controlan el bus

`STOCK_SYNC_MODE` (`rest` · `rabbitmq` · `disabled`), `BOOKING_REST_STOCK_URL`,
`API_KEY`, `INTEGRATION_API_KEYS`, `RABBITMQ_URL`, `RABBITMQ_EXCHANGE`,
`RABBITMQ_ROUTING_KEY`, `INVENTORY_SERVICE_ID`. Ver `.env.example` en la raíz.
Usa **un solo canal** a la vez para no duplicar actualizaciones de stock.
