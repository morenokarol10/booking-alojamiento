# 05 · Auditoría de rutas y seguridad (Semanas 11 y 16)

Revisión del 7 de diciembre de 2026, hecha sobre el código de los
controladores (`src/**/*.controller.ts`) y `src/main.ts`. Objetivo: que no
quede ninguna ruta activa sin la protección que le corresponde, ninguna ruta
de depuración olvidada y ningún secreto en logs.

Leyenda: 🌐 pública · 🔑 JWT de usuario · 👤 rol requerido · 🤝 API Key / OAuth de Booking · ⏱️ rate-limit

## API del producto `/api/v1` (⏱️ 300/min por IP en todas)

| Método y ruta | Protección | Nota |
| :--- | :--- | :--- |
| `GET /api/v1/alojamientos` | 🌐 | Catálogo; JSON, JSON-LD o HAL según `Accept` |
| `GET /api/v1/alojamientos/:id` | 🌐 | `:id` validado como UUID |
| `POST /api/v1/alojamientos` | 🔑👤 admin, empleado | |
| `PUT /api/v1/alojamientos/:id` | 🔑👤 admin, empleado | |
| `DELETE /api/v1/alojamientos/:id` | 🔑👤 admin | |
| `GET /api/v1/favoritos` | 🔑 | Solo los del propio usuario |
| `POST /api/v1/favoritos` | 🔑 | |
| `DELETE /api/v1/favoritos/:alojamientoId` | 🔑 | |
| `POST /api/v1/auth/register` | 🌐 ⏱️ 10/min | Contra fuerza bruta |
| `POST /api/v1/auth/login` | 🌐 ⏱️ 10/min | Verificado en Azure: 429 al intento 11 |
| `GET /api/v1/auth/me` | 🔑 | |
| `PUT /api/v1/auth/me` | 🔑 | |
| `PUT /api/v1/auth/me/payment-method` | 🔑 | Pago simulado; no guarda números de tarjeta |
| `POST /api/v1/reservas` | 🔑👤 cliente | Exige `Idempotency-Key` |
| `GET /api/v1/reservas/mis-reservas` | 🔑👤 cliente | Filtra por `cliente_id = usuario` |
| `POST /api/v1/reservas/:id/cancelar` | 🔑👤 cliente | Filtra por `cliente_id = usuario` |
| `POST /api/v1/reservas/:id/cancelar-admin` | 🔑👤 admin, empleado | |
| `GET /api/v1/reservas` | 🔑👤 admin, empleado | |
| `POST /api/v1/reservas/:externalOrderId/checkin` | 🔑👤 admin | Avisa a Booking (Circuit Breaker + Bulkhead) |
| `POST /api/v1/reservas/:reservationId/checkin-local` | 🔑👤 admin | |
| `POST /api/v1/reservas/:reservationId/checkout` | 🔑👤 admin | |
| `POST /api/v1/reservas/:reservationId/limpieza/completar` | 🔑👤 admin | |
| `GET/POST /api/v1/admin/usuarios`, `PUT …/usuarios/:id/rol` | 🔑👤 admin | Protección a nivel de clase |
| `GET /api/v1/admin/eventos` | 🔑👤 admin | |
| `GET/POST /api/v1/admin/clientes` | 🔑👤 admin, empleado | |

## API de integración `/api/v2` (sin rate-limit propio: lo controla el Gateway de Booking)

| Método y ruta | Protección | Nota |
| :--- | :--- | :--- |
| `GET /api/v2/alojamientos/health` | 🌐 | Semáforo; no expone datos sensibles |
| `GET /api/v2/alojamientos`, `/:id`, `/:id/habitaciones` | 🌐 | Catálogo público por contrato |
| `GET /api/v2/alojamientos/:id/availability`, `/:id/disponibilidad` | 🌐 | Disponibilidad (la usa también la app) |
| `GET /api/v2/alojamientos/:id/calendario` | 🌐 | Ocupación agregada, sin datos de huéspedes |
| `POST /api/v2/alojamientos/search` | 🌐 | Búsqueda |
| `POST /api/v2/alojamientos/availability` | 🌐 | **Crea una cotización** (ver hallazgo H1) |
| `GET /api/v2/alojamientos/eventos`, `/:id/inventario` | 🤝 | Feed y reconciliación |
| `POST /api/v2/alojamientos/orders/create`, `…/:orderId/cancel`, `…/:orderId/checkout` | 🤝 | Saga + idempotencia |
| `POST /api/v2/reservas` (alias) | 🤝 | |
| `GET/POST /api/v2/clientes` | 🤝 | Sincronización de huéspedes |

## Otras rutas

| Ruta | Protección | Nota |
| :--- | :--- | :--- |
| `GET /` | 🌐 | Redirige al Marketplace |
| `/api/docs`, `/api/project-docs` | 🌐 | Swagger: publicar el contrato es intencional (API-First) |
| `/`, `/login`, `/admin` (archivos web) | 🌐 | El panel pide login; la API valida rol en cada llamada |

## Hallazgos

| # | Hallazgo | Riesgo | Decisión |
| :---: | :--- | :--- | :--- |
| H1 | `POST /api/v2/alojamientos/availability` es pública y **escribe** una cotización en la base, sin límite propio | Medio: un cliente abusivo podría llenar la tabla de cotizaciones (OWASP API4) | Se mantiene pública porque el contrato con Booking y la app la necesitan sin login. **Pendiente:** aplicarle un límite propio (por ejemplo 60/min por IP) sin tocar el resto de `/api/v2`, coordinándolo con Booking |
| H2 | El contador del rate-limit vive en memoria | Bajo con una instancia | Documentado. Si Azure escala a varias instancias, moverlo a Redis |
| H3 | Swagger es público | Bajo | Intencional: el contrato es la documentación oficial para Booking |
| H4 | No hay rutas de depuración ni de prueba expuestas | — | ✅ Verificado |
| H5 | Autorización a nivel de objeto (BOLA) | — | ✅ Las rutas de cliente filtran por `cliente_id = usuario` |
| H6 | Logs | — | ✅ La línea por petición registra método, ruta sin query, estado, duración y correlation-id; no registra cuerpos, tokens ni cabeceras |
| H7 | Secretos | — | ✅ Solo en variables de entorno de Azure y en `.env` (ignorado por Git) |
| H8 | Transporte | — | ✅ HTTPS en Azure; `amqps://` obligatorio para RabbitMQ en producción |
