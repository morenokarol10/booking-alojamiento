# 📜 Contratos (API-First)

Aquí viven los **contratos formales** del sistema. En SOA el contrato era el
WSDL; en este proyecto cumplen ese papel OpenAPI (REST) y Protobuf (gRPC)
(Semana 2: "Contrato WSDL/XML → OpenAPI/JSON"). El código se escribe **a partir
de** estos archivos, no al revés.

| Archivo | Tipo | Para qué sirve | Quién lo consume |
| :--- | :--- | :--- | :--- |
| `alojamientos-openapi-v2.yaml` | OpenAPI 3 | Contrato de **integración** con Booking (v2.2.0): health, catálogo, cotización, órdenes idempotentes, cancelación, check-out, eventos | Booking / Gateway externo |
| `booking-ec-project.openapi.yaml` | OpenAPI 3 | Contrato de la **API propia del producto** (`/api/v1`): auth, alojamientos, reservas, favoritos, admin | Marketplace web, panel admin y **app móvil** |
| `inventory.proto` | gRPC / Protobuf | Contrato de inventario compartido: `PushStockUpdate`, `GetSlotAvailability`, `StreamInventoryChanges` | Diseño de la sincronización de stock con Booking |
| `alojamientos.proto` | gRPC / Protobuf | Versión gRPC del contrato GDS (`AlojamientosService`: búsqueda, disponibilidad, órdenes, webhooks) | Diseño de referencia; el servidor gRPC no está desplegado |

## Dónde se ven publicados

- Swagger combinado (los dos OpenAPI): `/api/docs`
- Swagger generado desde los controladores NestJS: `/api/project-docs`

`src/main.ts` lee los dos YAML al arrancar y se niega a iniciar si no son
OpenAPI válidos: así el contrato no puede "desaparecer" del despliegue.

## Reglas de versionamiento (Semana 7)

- Cambio que agrega un campo **opcional** → versión MINOR, compatible.
- Cambio que elimina o vuelve **obligatorio** un campo → versión MAJOR, nueva ruta (`/api/v3`).
- `/api/v1` (producto) y `/api/v2` (integración) conviven: no se rompe a ningún consumidor.

> El archivo `alojamientos-openapi-v2.yaml` es el contrato oficial de la
> materia: **no se edita** sin acuerdo con el equipo de Booking.
