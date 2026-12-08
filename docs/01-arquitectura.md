# 01 · Arquitectura del sistema

## 1. Idea general

Estadía es un **proveedor de servicios de alojamiento** dentro del ecosistema
de Booking. Tiene tres tipos de consumidores (web, app móvil y Booking) y
ninguno toca la base de datos directamente: todos entran por el backend
NestJS. La integración con Booking pasa por una capa de mediación propia
(el "ESB de bolsillo" de la Semana 5) que publica los cambios de inventario
como eventos.

Es una **arquitectura híbrida SOA + REST + EDA** (Semana 2, Imagen 3):
servicios con contrato formal, APIs REST versionadas y eventos asíncronos
con Outbox.

## 2. Vista por capas

```mermaid
flowchart TB
  subgraph C["1 · Canales (consumidores)"]
    WEB["Marketplace web<br/>public/"]
    ADM["Panel admin<br/>public/admin/"]
    APP["App móvil Expo<br/>mobile_react_native/"]
    BK["Booking<br/>(Gateway externo)"]
  end

  subgraph E["2 · Borde y seguridad"]
    JWT["SupabaseAuthGuard + RolesGuard<br/>JWT de usuario"]
    KEY["IntegrationAuthGuard<br/>X-API-Key / OAuth"]
    VAL["ValidationPipe + DTOs"]
  end

  subgraph S["3 · Servicios (NestJS)"]
    V1["/api/v1 · producto<br/>auth · alojamientos · reservas · admin"]
    V2["/api/v2 · integración (BUS)<br/>catálogo · cotización · órdenes · clientes · eventos"]
  end

  subgraph M["4 · Mediación y eventos"]
    OUT[("integracion_outbox")]
    DIS["Despachador<br/>integration-stock-sync.service.ts"]
  end

  subgraph D["5 · Datos"]
    DB[("Supabase PostgreSQL<br/>+ Supabase Auth + RLS")]
  end

  subgraph X["6 · Sistemas externos"]
    RMQ["RabbitMQ / CloudAMQP<br/>exchange booking.events"]
    CORE["Booking Core API<br/>/api/v3/inventory/stock"]
  end

  WEB & ADM & APP --> JWT --> VAL --> V1
  BK --> KEY --> VAL --> V2
  V1 --> DB
  V2 --> DB
  DB -- misma transacción --> OUT
  OUT --> DIS
  DIS -- STOCK_SYNC_MODE=rabbitmq --> RMQ
  DIS -- STOCK_SYNC_MODE=rest --> CORE
  V1 -- check-in del huésped --> CORE
```

| Capa | Responsabilidad | Dónde está |
| :--- | :--- | :--- |
| 1 · Canales | Interfaces para personas y sistemas | `public/`, `mobile_react_native/`, Booking |
| 2 · Borde | Correlation-ID en cada petición, rate-limiting en `/api/v1`, autenticar, autorizar y validar antes de entrar | `src/common/http/`, `src/modules/auth/*.guard.ts`, `integration-auth.guard.ts`, `ValidationPipe` en `src/main.ts` |
| 3 · Servicios | Lógica de negocio por dominio (un módulo por capacidad) | `src/modules/*` |
| 4 · Mediación | Enrutar, transformar y publicar eventos con garantía de entrega | `src/modules/integration/integration-stock-sync.service.ts` + `integracion_outbox` |
| 5 · Datos | Persistencia, autenticación y seguridad por fila | Supabase, `database/` |
| 6 · Externos | Broker y núcleo de Booking | CloudAMQP, Booking Core |

## 3. Flujo síncrono + asíncrono de una reserva

```mermaid
sequenceDiagram
  autonumber
  participant B as Booking / App
  participant G as Guard (API Key o JWT)
  participant O as Servicio de órdenes
  participant DB as Supabase
  participant D as Despachador (cada 1 s)
  participant Q as RabbitMQ o Booking Core

  B->>G: POST orden + Idempotency-Key
  G->>O: petición autenticada y validada
  O->>DB: reserva + evento Outbox (UNA transacción)
  DB-->>O: OK
  O-->>B: 201 Created (≤ 3 s)
  Note over B,O: parte síncrona termina aquí
  D->>DB: claim_alojamiento_stock_outbox (10 eventos)
  D->>Q: stock.updated {item_id, available_units, date}
  Q-->>D: confirmación (publisher confirm / HTTP 2xx)
  D->>DB: finish_alojamiento_stock_outbox (entregado o error + reintento)
```

La respuesta al cliente **no espera** a Booking. Si RabbitMQ o Booking están
caídos, la reserva igual se confirma y el evento espera en la Outbox
(desacoplamiento temporal).

## 4. Los dos mundos de API

| | `/api/v1` — producto | `/api/v2` — integración |
| :--- | :--- | :--- |
| Consumidor | Marketplace, panel, app móvil | Booking |
| Seguridad | JWT de Supabase + roles (`cliente`, `admin`) | `X-API-Key` o token OAuth (JWKS) |
| Contrato | `contracts/booking-ec-project.openapi.yaml` | `contracts/alojamientos-openapi-v2.yaml` |
| Errores | JSON de NestJS | `application/problem+json` (RFC 7807) |
| Módulos | `auth`, `accommodations`, `reservations`, `admin` | `integration` |

La app móvil usa `/api/v1` y, para disponibilidad y cotización, los endpoints
públicos de `/api/v2` (sin API Key). Así web, app y Booking **comparten el
mismo inventario** y nunca se vende dos veces la misma habitación.

## 5. Relación con la teoría del curso

| Semana | Concepto | Cómo aparece en el proyecto |
| :---: | :--- | :--- |
| 1 | Topologías (P2P vs Hub/ESB vs EDA) | Booking no se conecta punto a punto con la base: pasa por el bus; los cambios de stock salen por un Event Bus |
| 1 | API-First | Los contratos de `contracts/` se escribieron antes que el código; `main.ts` no arranca sin ellos |
| 2 | REST, versionamiento en URL, códigos HTTP | `/api/v1` y `/api/v2` conviven; 201, 400, 401, 404, 409, 503 |
| 2 | Swagger | `/api/docs` y `/api/project-docs` |
| 3 | gRPC / Protobuf | `contracts/inventory.proto` y `alojamientos.proto` (diseño del canal de inventario; el servidor gRPC no está desplegado) |
| 4 | GraphQL | No se usa: el catálogo es pequeño y REST basta (decisión consciente) |
| 5 | ESB: enrutamiento, transformación, orquestación | `src/modules/integration/` (ver su README) |
| 5 | Message Translator | Mappers camelCase ↔ snake_case y conversión al formato `item_id`/`available_units` de Booking |
| 5 | Colas y tópicos (RabbitMQ) | Exchange `booking.events`, routing key `stock.updated`, mensajes persistentes y publisher confirms |
| 6 | Saga y compensación | Crear orden ↔ cancelar libera stock (`integration-order.service.ts`) |
| 6 | Correlation ID | `X-Correlation-ID` en todas las peticiones (`src/common/http/correlation-id.middleware.ts`): lo envía la app, lo respeta o genera el backend y viaja hasta Booking |
| 6 | Transactional Outbox | `integracion_outbox` escrita en la misma transacción que la reserva |
| 7 | Contratos y compatibilidad | Cambios aditivos (campos opcionales, migraciones que no borran columnas) |
| 7 | Canonical Data Model | Cédula/RUC/pasaporte validados igual para todos (`integration-document-validator.ts`), dinero como string decimal |
| 8 | API Gateway / BFF | Booking actúa como Gateway externo; para web y app, NestJS es el **único punto de entrada** y aplica en el borde lo que haría un Gateway: rate-limiting por IP (300/min en `/api/v1`, 10/min en login y registro, con `RateLimit-*` y `Retry-After`) y correlation-id (`src/common/http/`) |
| 9 | Pruebas | `*.spec.ts` unitarias por servicio, `test/app.e2e-spec.ts`, smoke real `npm run test:e2e:booking` |
| 10 | Observabilidad | Health con semáforo GREEN/YELLOW/RED; `X-Correlation-ID` en todas las peticiones, propagado a Booking (check-in, REST de stock y propiedad `correlationId` de RabbitMQ); una línea de log por petición con método, ruta, estado, duración e ID; `attempts`/`last_error` en la Outbox (sin OpenTelemetry/Jaeger) |
| 11 | Seguridad | JWT + roles, API Key/OAuth entre sistemas, HTTPS y `amqps://` obligatorios en producción, RLS en Supabase, token de la app en `expo-secure-store`, secretos solo en variables de entorno |
| 12 | Interoperabilidad semántica | El catálogo responde, según la cabecera `Accept`, en JSON normal, **JSON-LD** de schema.org (`Hotel`, `Offer`, `PostalAddress`, `GeoCoordinates`) o **HAL** con `_links` a disponibilidad, cotizar y reservar (`src/modules/accommodations/hypermedia/`) |
| 14 | ETL / calidad de datos | Pipeline `src/etl/`: extrae el catálogo **por la API** y un CSV legado, transforma al modelo canónico, valida las 5 dimensiones (completitud, exactitud, consistencia, actualidad, unicidad), manda lo que falla a una **dead-letter**, carga con **upsert** idempotente y publica `pipeline.completado` |
| 15 | Resiliencia | Idempotencia persistida, Retry con backoff + jitter, dead-letter con alerta, Circuit Breaker y Bulkhead hacia Booking (`src/common/resilience/`) |

## 6. Patrones de integración (Hohpe & Woolf) presentes

| Patrón | Implementación |
| :--- | :--- |
| Message Translator | `alojamiento.mapper.ts`, `reserva.mapper.ts`, `publish()`/`publishRest()` |
| Content/Config-Based Router | `STOCK_SYNC_MODE` decide REST o RabbitMQ |
| Transactional Outbox + Guaranteed Delivery | `integracion_outbox` + reintentos |
| Idempotent Receiver | `integracion_idempotencia` + `Idempotency-Key` |
| Event-Carried State Transfer | Snapshot absoluto de unidades disponibles por noche |
| Canonical Data Model | `clientes_integracion`, formatos de documento y dinero comunes |
| Health Check | `GET /api/v2/alojamientos/health` |

## 7. Arquitectura objetivo (diseño, no desplegado)

Para escalar, el monolito modular puede dividirse en siete microservicios,
cada uno con su base: `ms_catalog`, `ms_rooms`, `ms_inventory`, `ms_pricing`,
`ms_orders`, `ms_reception`, `ms_housekeeping`. El script de diseño está en
`database/architecture/alojamientos-master-schema.sql`. Hoy esos dominios ya
están separados como **módulos** NestJS, lo que facilita esa división futura.
