# 📚 Documentación del proyecto Estadía (Alojamientos)

Empieza aquí. Esta carpeta reúne todo lo que necesitas para explicar el
proyecto sin buscar entre el código.

| Documento | Para qué |
| :--- | :--- |
| [01-arquitectura.md](./01-arquitectura.md) | Arquitectura por capas, diagramas y relación con la teoría de cada semana |
| [02-auditoria-retos.md](./02-auditoria-retos.md) | Qué faltaba del Reto 2, qué se completó y qué cubre el Reto 3 |
| [03-guia-sustentacion.md](./03-guia-sustentacion.md) | Preguntas probables del ingeniero con su respuesta y el archivo que lo demuestra |
| [04-game-day.md](./04-game-day.md) | Mini game day de caos (Semana 15): hipótesis, método, rollback y resultados |
| [05-auditoria-rutas.md](./05-auditoria-rutas.md) | Todas las rutas con su protección y los hallazgos de seguridad |
| [06-esb-vs-microservicios.md](./06-esb-vs-microservicios.md) | Checklist de decisión de la Semana 13 aplicado al proyecto |
| [07-bitacora-ia.md](./07-bitacora-ia.md) | Uso crítico de IA (Criterio 3): qué propuso, qué falló y qué se decidió |
| [arquitectura.html](./arquitectura.html) | Diagramas visuales: ábrelo con doble clic en el navegador (necesita internet) |

---

## 🔎 ¿Dónde está…? (búsqueda rápida)

| Si te preguntan por… | Abre esto |
| :--- | :--- |
| **El bus / ESB** | `src/modules/integration/` (lee su `README.md`) |
| El despachador de eventos (Outbox → RabbitMQ / REST) | `src/modules/integration/integration-stock-sync.service.ts` |
| La tabla Outbox | `database/migrations/202611080001_alojamientos_v2_core.sql` (tabla `integracion_outbox`) |
| El broker RabbitMQ (exchange, routing key) | Variables `RABBITMQ_*` en `.env.example`; código en `integration-stock-sync.service.ts` → `publish()` |
| La Saga de reservas | `src/modules/integration/integration-order.service.ts` |
| La idempotencia (`Idempotency-Key`) | `integration-order.service.ts` (servidor) y `mobile_react_native/src/hooks/useConfirmarReserva.ts` (app) |
| Los contratos OpenAPI y gRPC | `contracts/` (lee su `README.md`) |
| Swagger | `/api/docs` y `/api/project-docs`; se configura en `src/main.ts` |
| La seguridad entre sistemas (API Key / OAuth) | `src/modules/integration/integration-auth.guard.ts` |
| La seguridad de usuarios (JWT y roles) | `src/modules/auth/supabase-auth.guard.ts` y `roles.guard.ts` |
| Los mappers (transformación de mensajes) | `src/modules/accommodations/entities/alojamiento.mapper.ts`, `src/modules/reservations/entities/reserva.mapper.ts` |
| Errores estándar (Problem Details) | `src/modules/integration/integration-problem.filter.ts` |
| El health check / semáforo | `src/modules/integration/integration-health.service.ts` |
| El feed de eventos CloudEvents | `src/modules/integration/integration-feed.service.ts` |
| El check-in enviado a Booking | `src/modules/reservations/reservations.service.ts` (+ reintento en `booking-checkin-retry.scheduler.ts`) |
| La base de datos y migraciones | `database/` (lee su `README.md`) |
| La normalización 3FN | `database/migrations/202612180001_normalizacion_3fn.sql` |
| El pipeline ETL (Semana 14) | `src/etl/` (lee su `README.md`); se ejecuta con `npm run etl:tarifas` |
| El archivo legado de prueba | `data/legado/tarifas-channel-manager.csv` |
| La resiliencia (Circuit Breaker, Bulkhead) | `src/common/resilience/` |
| El rate-limit y el correlation-id | `src/common/http/` (se activan en `src/main.ts`) |
| La prueba del caos / game day | `docs/04-game-day.md` |
| Qué rutas son públicas y cuáles protegidas | `docs/05-auditoria-rutas.md` |
| ¿Por qué no un ESB comercial? | `docs/06-esb-vs-microservicios.md` |
| Cómo se usó la IA | `docs/07-bitacora-ia.md` |
| Las pruebas | archivos `*.spec.ts` junto a cada servicio; smoke real en `scripts/smoke-booking-integration.mjs` |
| El despliegue (CI/CD) | `.github/workflows/main_alojamiento-karol-puce.yml` (Azure), `render.yaml`, `Dockerfile` |
| La página web (Marketplace) | `public/index.html`, `public/app.js` |
| El panel de administración | `public/admin/` |
| **La app móvil (Reto 3)** | `mobile_react_native/` (lee su `README.md`) |
| El cliente HTTP de la app | `mobile_react_native/src/api/client.ts` |
| Las pantallas de la app | `mobile_react_native/src/screens/` |

## Estructura general

```text
booking-alojamiento/
├── docs/                  ← ESTÁS AQUÍ: arquitectura, auditoría y guía
├── contracts/             ← contratos API-First (OpenAPI + .proto)
├── database/              ← esquema, migraciones y verificaciones SQL
├── src/                   ← backend NestJS (proveedor de servicios)
│   ├── main.ts            ← arranque, Swagger, validación, archivos web
│   ├── common/            ← resiliencia (Circuit Breaker, Bulkhead) y borde HTTP
│   ├── etl/               ← pipeline ETL de tarifas (Semana 14)
│   ├── supabase/          ← conexión a la base de datos
│   └── modules/
│       ├── auth/          ← registro, login, JWT, roles
│       ├── accommodations/← catálogo de alojamientos y favoritos (/api/v1)
│       ├── reservations/  ← reservas, check-in/out, limpieza (/api/v1)
│       ├── admin/         ← usuarios y eventos para el panel
│       └── integration/   ← 🚌 EL BUS: integración con Booking (/api/v2)
├── public/                ← Marketplace web, login y panel admin
├── mobile_react_native/   ← 📱 app móvil Expo (Reto 3)
├── data/legado/           ← archivo CSV del sistema legado (fuente del ETL)
├── scripts/               ← seeds, smoke test y empaquetado Azure
├── test/                  ← prueba e2e de NestJS
├── .github/workflows/     ← CI/CD hacia Azure
├── Dockerfile, render.yaml← despliegue en contenedor / Render
└── README.md              ← documento principal del Reto 2
```

Las carpetas `dist/`, `node_modules/` y `tsconfig.build.tsbuildinfo` se generan
solas al compilar; no hay que tocarlas y están excluidas de Git.
