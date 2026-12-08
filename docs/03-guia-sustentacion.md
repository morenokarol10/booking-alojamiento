# 03 · Guía de sustentación

Preguntas probables del ingeniero, con una respuesta corta y el archivo que
debes abrir para demostrarla.

---

### 1. ¿Dónde está el bus?
En `src/modules/integration/`. Es un ESB simplificado dentro del código, como
propone la Semana 5: recibe a Booking (guard de API Key), transforma los
mensajes (mappers), enruta según `STOCK_SYNC_MODE` y publica los cambios de
stock en RabbitMQ (`booking.events` / `stock.updated`) o por REST a Booking Core.
**Abrir:** `src/modules/integration/README.md` → `integration-stock-sync.service.ts`.

### 2. ¿Qué pasa si RabbitMQ o Booking se caen?
La reserva se confirma igual. El evento queda guardado en
`integracion_outbox` porque se escribió en la misma transacción que la
reserva. Después:
- Tras 5 fallos seguidos se **abre el Circuit Breaker**: durante 30 s no se
  llama a Booking ni se gastan reintentos; luego se prueba con un solo evento.
- Cada evento fallido espera más antes de reintentar (backoff exponencial
  con **jitter**, hasta 5 min), para no golpear a Booking todos a la vez.
- Si un evento falla 20 veces pasa a **dead-letter** y el backend escribe
  `ALERTA DLQ` en los logs; se revisa en `v_outbox_dead_letter`.
Cuando Booking vuelve, se entrega lo pendiente. Nada se pierde.
**Abrir:** `src/modules/integration/README.md` (tabla de resiliencia).

### 3. ¿Por qué Outbox y no publicar directo a RabbitMQ?
Si se publica directo y la base falla después, queda un evento "fantasma";
si se guarda en la base y la publicación falla, se pierde el evento. La
Outbox hace las dos cosas atómicas: o se guardan reserva y evento, o ninguno.

### 4. ¿Cómo evitas reservas duplicadas si el cliente reintenta?
Con `Idempotency-Key` (UUID v4). El servidor guarda la clave y un hash del
cuerpo en `integracion_idempotencia` durante 24 h: misma clave y mismo cuerpo devuelven
la respuesta original; misma clave con otro cuerpo se rechaza. La app móvil
genera una clave por cada intención de compra.
**Abrir:** `integration-order.service.ts` y `mobile_react_native/src/hooks/useConfirmarReserva.ts`.

### 5. ¿Dónde está la Saga y cuál es la compensación?
Crear orden = validar documento y clave → usar la cotización con precio congelado → descontar el inventario de cada noche → confirmar (todo en la función `create_alojamiento_order_v2` de Supabase).
Cancelar es la acción compensatoria: libera las noches y genera un nuevo
evento de stock. **Abrir:** `integration-order.service.ts`.

### 6. ¿Cómo se comunica la app móvil con el sistema?
Solo por HTTPS contra el backend en Azure (`src/api/client.ts`), con JWT en
`Authorization`, `X-Correlation-Id` en cada petición y timeouts. Nunca toca
Supabase ni RabbitMQ directamente. El token se guarda cifrado con
`expo-secure-store`.

### 6b. ¿Qué hace la app si se cae la red justo al reservar?
Reintenta sola hasta 4 veces, con esperas crecientes y aleatorias (backoff
exponencial + jitter), siempre con la **misma** `Idempotency-Key`. Si el primer
intento sí llegó al servidor, el backend devuelve esa misma reserva: nunca
se cobra ni se reserva dos veces. Mientras tanto la pantalla dice
"Reintentando (intento 2 de 4)", y si se agotan los intentos no dice "falló"
sino que la reserva **pudo** registrarse y ofrece reintentar o revisar Mis
reservas. Los errores permanentes (sin cupo, datos inválidos) no se reintentan.
Si el token vence (401), se pide login y al volver se confirma con la misma
clave para conocer el estado real.
**Abrir:** `mobile_react_native/src/utils/reintentos.ts` y `src/hooks/useConfirmarReserva.ts`.

### 7. ¿La app afecta la integración con Booking?
No. Usa los mismos endpoints que la web y el mismo inventario compartido;
cada reserva produce su evento de stock igual que en la web. No se cambió
ninguna ruta ni contrato del backend.

### 8. ¿Qué contratos tiene el proyecto?
Dos OpenAPI (integración v2 y producto v1) y dos `.proto` de diseño. Están
en `contracts/` y se publican en `/api/docs`. **Abrir:** `contracts/README.md`.

### 8b. ¿Qué estándares de interoperabilidad semántica aplicaste?
El catálogo (`GET /api/v1/alojamientos` y `/:id`) usa **negociación de
contenido** con la cabecera `Accept`:
- `application/json` (por defecto): la respuesta de siempre; nadie se rompe.
- `application/ld+json`: **JSON-LD** con schema.org (`Hotel`, `Offer`,
  `PostalAddress`, `GeoCoordinates`, `HotelRoom`). Cualquier sistema que
  conozca schema.org entiende cada campo sin leer nuestra documentación.
  Los precios van como texto decimal (`"66.00"`) con `priceCurrency` ISO 4217,
  para no perder precisión.
- `application/hal+json`: **HAL** con `_links` a disponibilidad, cotizar y
  reservar; el cliente navega sin construir URLs a mano.
La respuesta incluye `Vary: Accept` para que ningún caché mezcle formatos.
**Abrir:** `src/modules/accommodations/hypermedia/alojamiento-hypermedia.ts`.
**Probar:** `curl -H "Accept: application/ld+json" https://…/api/v1/alojamientos/{id}`

### 9. ¿Cómo versionas sin romper a los consumidores?
Versión en la URL (`/api/v1`, `/api/v2`) y solo cambios aditivos. Ejemplo:
la normalización 3FN agregó tablas sin borrar las columnas que ya usa la API.

### 10. ¿Cómo está la seguridad?
- Usuarios: JWT de Supabase + roles `cliente`/`admin` (`supabase-auth.guard.ts`, `roles.guard.ts`).
- Sistemas: `X-API-Key` u OAuth con JWKS (`integration-auth.guard.ts`).
- Transporte: HTTPS y `amqps://` obligatorio en producción.
- Datos: RLS en Supabase; la service-role key solo vive en el servidor.
- Secretos: solo en variables de entorno de Azure/Render, nunca en Git.

### 11. ¿Cómo sabes si el sistema está sano? (observabilidad)
`GET /api/v2/alojamientos/health` mide la base cada 4 s y responde con
semáforo: GREEN (< 200 ms), YELLOW (200–800 ms), RED (> 800 ms) y 503 si no
responde. Además: logs del despachador, columnas de error en la Outbox y
correlation-id en las órdenes.

### 11b. ¿Cómo rastreas una petición de punta a punta?
Cada petición lleva un `X-Correlation-ID`: el que manda el cliente (la app
manda uno por petición) o uno que genera el backend. Se devuelve en la
respuesta, aparece en la línea de log de esa petición
(`POST /api/v1/reservas 201 340ms correlationId=…`) y viaja a Booking en el
check-in, en el REST de stock y como `correlationId` del mensaje RabbitMQ.
Con ese ID se encuentra en los logs de Azure todo lo que pasó.
**Abrir:** `src/common/http/correlation-id.middleware.ts`.

### 11c. ¿Tienes rate-limiting si no usas Kong?
Sí, en el borde del propio backend: 300 peticiones por minuto por IP en
`/api/v1` y 10 por minuto en login y registro (contra fuerza bruta, OWASP
API4). Al superar el límite responde 429 con `Retry-After`, que la app
móvil respeta en sus reintentos. No se aplica a `/api/v2` porque ese tráfico
lo controla el Gateway de Booking. Limitación conocida: el contador está en
memoria; con varias instancias habría que usar Redis.
**Abrir:** `src/common/http/rate-limit.middleware.ts`.

### 11d. ¿Tienes un pipeline de datos (ETL)?
Sí: `npm run etl:tarifas` (código en `src/etl/`).
1. **Extract:** el catálogo se lee por la **API pública** (no por la base
   interna: encapsulamiento) y además un CSV de un channel manager legado.
2. **Transform:** ambos al modelo canónico `TarifaCanonica` (decimales con
   coma → punto, fechas dd/mm/aaaa → ISO, códigos y ciudades normalizados).
3. **Calidad:** las 5 dimensiones. Ejemplos reales del CSV: precio vacío
   (completitud), 0,01 o negativo (exactitud), alojamiento que no existe,
   moneda EUR o precio 89 % distinto del catálogo (consistencia), exportación
   de agosto (actualidad), fila repetida (unicidad).
4. **Dead-letter:** cada rechazo se guarda con su dimensión, línea y motivo
   en `etl_dead_letter`, y el pipeline muestra una ALERTA; no se detiene.
5. **Load:** upsert por clave natural: ejecutarlo dos veces no duplica nada.
6. **Evento:** al final publica `pipeline.completado` en `eventos_log`,
   solo después de cargar (nunca anuncia datos que no existen). Si falla, la
   ejecución queda FALLIDA y no se publica nada.
**Abrir:** `src/etl/README.md`.

### 12. ¿Qué pruebas tienes?
Unitarias (`*.spec.ts` junto a cada servicio, con Jest), una e2e de NestJS
(`test/app.e2e-spec.ts`) y un smoke real contra Azure
(`npm run test:e2e:booking`).

### 13. ¿La base está en 3FN?
Ahora sí para proveedores, servicios e imágenes: tablas propias y relación
muchos a muchos (`202612180001_normalizacion_3fn.sql`). Las columnas de
arreglos se conservan solo como caché de lectura para no romper la API, y un
trigger las mantiene coherentes.

### 14. ¿Por qué no usaste GraphQL ni un Gateway propio como Kong?
GraphQL no aporta en un catálogo pequeño con pocas pantallas; REST es más
simple de cachear y documentar. Booking ya actúa como Gateway del ecosistema,
y para web y app el backend NestJS es el único punto de entrada.

### 15. ¿Cómo escalaría esto?
Los módulos NestJS ya separan dominios; el diseño de 7 microservicios con
base propia está en `database/architecture/alojamientos-master-schema.sql`.

---

## Demostración en vivo sugerida (5 minutos)

1. Abrir `/api/v2/alojamientos/health` → mostrar el semáforo.
2. Abrir `/api/docs` → mostrar los dos contratos.
3. En la app: buscar → detalle → fechas → cotizar → reservar → ver voucher QR.
4. En Supabase: mostrar la nueva fila en `integracion_outbox` con `delivered_at` lleno.
5. En VS Code: abrir `src/modules/integration/README.md` y recorrer el diagrama.
