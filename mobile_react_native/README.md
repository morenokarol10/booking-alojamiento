# App móvil de Alojamientos (Reto 3 · React Native + Expo)

App para el **cliente final**: explorar alojamientos, ver el detalle, reservar,
ver y cancelar sus reservas y mostrar el voucher con QR. Es **solo un cliente
HTTP** del backend ya desplegado en Azure: no modifica el backend, sus
contratos OpenAPI ni la integración con Booking Central.

> Lugar de la app en la arquitectura general (capas, bus y flujo hacia
> Booking): [../docs/01-arquitectura.md](../docs/01-arquitectura.md).
> Comparación web ↔ app: [../docs/02-auditoria-retos.md](../docs/02-auditoria-retos.md).

## Contrato real usado (guía §2.1)

Rutas leídas del backend (`src/modules/**/*.controller.ts` y
`contracts/alojamientos-openapi-v2.yaml`); la app no usa ninguna otra.

| Función en la app | Método + ruta real | Body / query | Respuesta |
| :--- | :--- | :--- | :--- |
| Listar catálogo | `GET /api/v1/alojamientos` | `ciudad?`, `precioMaximo?` | `{ data: [...] }` |
| Detalle | `GET /api/v1/alojamientos/{id}` (UUID) | — | `{ data: {..., tiposHabitacion[]} }` |
| Disponibilidad por tipo | `GET /api/v2/alojamientos/{codigoIntegracion}/availability` | `checkin`, `checkout` | `{ tipos: [{ codigo, available_rooms }] }` |
| Cotización (precio + IVA) | `POST /api/v2/alojamientos/availability` | `alojamientoId` (código), `tipoHabitacionCodigo`, `fechaInicio`, `fechaFin`, `cantidadHabitaciones`, `ocupantes` | `{ cotizacionId, precioTotalCotizado, desglosePrecio }` |
| Iniciar sesión | `POST /api/v1/auth/login` | `email`, `password` | `{ data: { user, session.accessToken } }` |
| Crear cuenta | `POST /api/v1/auth/register` | `fullName`, `phone`, `email`, `password`, `cedula` | igual que login (sesión o confirmar correo) |
| Crear reserva | `POST /api/v1/reservas` · `Authorization: Bearer` · `Idempotency-Key` | `alojamientoId`, `tipoHabitacionCodigo`, `cantidadHabitaciones`, `fechaCheckin`, `fechaCheckout`, `numHuespedes`, `cotizacionId`, `metodoPagoSimulado` | `{ data: Reserva }` |
| Mis reservas | `GET /api/v1/reservas/mis-reservas` · `Bearer` | — | `{ data: [Reserva] }` |
| Cancelar | `POST /api/v1/reservas/{id}/cancelar` · `Bearer` | `{ confirmacionPagoSimulado: true }` | `{ data: Reserva }` |

Reglas del backend reflejadas en la app:

- **Cancelar:** solo reservas `confirmada` hechas en el sitio, con fecha de entrada aún no pasada. Las de Booking se cancelan solo desde Booking.
- **Reembolso:** del 100 % si faltan 48 h o más para el check-in (14:00 de Ecuador); si no, no hay reembolso.
- **Cuentas:** el login es solo para cuentas de cliente; la administración sigue en la web.

## Ejecutar

```powershell
cd mobile_react_native
npm install
copy .env.example .env
npx tsc --noEmit
npx expo install --check
npx expo start
```

Escanea el QR con **Expo Go** en el celular. En el navegador puede haber
bloqueos de CORS: se prueba en el celular o el emulador, nunca cambiando el
backend.

## APK (EAS)

```powershell
npx eas-cli login
npx eas-cli build -p android --profile preview
```

`eas.json` ya trae `buildType: apk` y la URL de Azure en `EXPO_PUBLIC_API_URL`.

## Estructura

```text
App.tsx                         NavigationContainer + sesión
src/config.ts                   URL base (EXPO_PUBLIC_API_URL) y colores
src/api/client.ts               Axios: X-Correlation-Id, Bearer, timeouts, errores
src/types/index.ts              Modelos y normalizadores tolerantes (§4.1)
src/auth/SessionContext.tsx     Token JWT en expo-secure-store
src/hooks/useConfirmarReserva.ts  Idempotency-Key por intención de compra (§5.1)
src/utils/fechas.ts             Noches, hora de Ecuador, reglas de cancelación
src/navigation/AppNavigator.tsx Stack: Catálogo → Detalle → Confirmación → Voucher (+ Mis reservas, Login)
src/screens/*.tsx               Pantallas
```

## Resiliencia de la app (Semanas 15 y 16)

| Situación | Qué hace la app | Archivo |
| :--- | :--- | :--- |
| Red caída, timeout o HTTP 408/425/429/5xx | Reintenta sola con backoff exponencial + jitter (lecturas: 3 intentos; reserva: 4) y respeta `Retry-After` | `src/utils/reintentos.ts` |
| Error permanente (400, 403, 404, 409, 422) | No reintenta: muestra el motivo y ofrece "Volver a elegir" | `src/hooks/useConfirmarReserva.ts` |
| Reserva en reintento | Muestra "Reintentando (intento 2 de 4)… tu reserva no se duplicará" | `src/screens/ConfirmacionScreen.tsx` |
| Se agotan los reintentos | Estado **incierto**: avisa que la reserva pudo registrarse y ofrece Reintentar (misma `Idempotency-Key`, sin duplicar) o revisar Mis reservas | `useConfirmarReserva.ts` |
| Token vencido (401) | Cierra la sesión en cualquier pantalla, el login explica el motivo y, al volver, la confirmación se repite con la misma clave para obtener el estado real | `src/api/client.ts`, `src/auth/SessionContext.tsx` |
| Cancelar reserva | **No** se reintenta sola: no lleva clave de idempotencia | `src/api/client.ts` |

La regla clave: solo se reintenta lo idempotente. Las lecturas (GET) lo son
siempre; la creación de la reserva lo es porque viaja siempre con la misma
`Idempotency-Key` y el backend la guarda en `reservas_marketplace_idempotencia`.

