# 02 · Auditoría: Reto 2 → Reto 3

Fecha de esta revisión: 6 de diciembre de 2026.

## A. Pendientes del Reto 2 y su estado

| # | Pendiente detectado | Estado | Qué se hizo / qué falta |
| :---: | :--- | :--- | :--- |
| 1 | Esquema sin 3FN: `proveedor_id` sin tabla, `servicios` y `urls_imagenes` como arreglos | ✅ **Resuelto en código** · ⏳ falta aplicarlo en Supabase | Nueva migración `database/migrations/202612180001_normalizacion_3fn.sql` (tablas `proveedores_alojamiento`, `catalogo_servicios`, `alojamiento_servicios`, `alojamiento_imagenes`, clave foránea y vista). Probada en PostgreSQL 16: idempotente y sincronizada por triggers. Pasos en `database/README.md` |
| 2 | No había un lugar que explicara dónde está el bus | ✅ Resuelto | `src/modules/integration/README.md` y tabla "¿Dónde está…?" en `docs/README.md` |
| 3 | Faltaba la arquitectura relacionada con la teoría del curso | ✅ Resuelto | `docs/01-arquitectura.md` y `docs/arquitectura.html` |
| 4 | README con "próximos pasos" desactualizados (pedía "añadir Outbox y broker", que ya existían) | ✅ Corregido | Sección 7 del `README.md` actualizada |
| 5 | La estructura del proyecto del README no mostraba `integration/`, `docs/` ni la app móvil | ✅ Corregido | Sección 4.8 del `README.md` |
| 6 | Carpetas sin explicación (`contracts/`, `database/`, `scripts/`) | ✅ Resuelto | Un `README.md` dentro de cada una |
| 7 | Despliegue público sin verificar (Render dio 503/timeout) | ⏳ **Acción tuya** | Comprobar en el navegador las URL de la sección C |
| 8 | Host gRPC distinto entre `alojamientos-openapi-v2.yaml` e `inventory.proto` | ⏳ Depende del equipo de Booking | No se cambió el contrato oficial; hay que confirmarlo con el líder técnico |
| 9 | Pago simulado | ℹ️ Limitación aceptada | No hay pasarela real; es parte del alcance del prototipo |
| 10 | Rate-limiting propio y rotación de secretos | ℹ️ Recomendación | Booking aplica el límite en su Gateway; se documenta como mejora futura |

**Qué NO se tocó, a propósito:** ningún archivo `.ts` del backend, ningún
contrato y ninguna ruta. Mover carpetas de código rompería los `import`,
el `Dockerfile` y el workflow de Azure, y podría cortar la integración con
Booking. El orden se logró con documentación y señaléticas.

## B. Reto 3: de la página web a la app móvil

La app está en `mobile_react_native/` (React Native + Expo SDK 58) y es
**solo un cliente HTTP** del mismo backend en Azure: no duplica lógica ni base.

| Función de la web | En la app | Pantalla |
| :--- | :--- | :--- |
| Explorar catálogo con filtros | ✅ | `CatalogoScreen.tsx` |
| Ver detalle, tipos de habitación y calendario | ✅ | `DetalleScreen.tsx`, `CalendarioRango.tsx` |
| Disponibilidad real y cotización con IVA | ✅ (endpoints v2 públicos) | `DetalleScreen.tsx` |
| Registro e inicio de sesión de clientes | ✅ (token en `expo-secure-store`) | `LoginScreen.tsx` |
| Reservar sin duplicar (Idempotency-Key) | ✅ | `ConfirmacionScreen.tsx` + `useConfirmarReserva.ts` |
| Mis reservas y cancelación con regla de 48 h | ✅ | `MisReservasScreen.tsx` |
| Voucher con código QR | ✅ | `VoucherQrScreen.tsx` |
| Panel de administración | ❌ a propósito | Sigue en la web (`/admin/`): la app es para el cliente final |

**Por qué no afecta a Booking:** la app crea reservas por `POST /api/v1/reservas`,
que usa el mismo inventario compartido (migración
`202612120001_unified_marketplace_inventory.sql`). Cada reserva genera su
evento en la Outbox y el despachador avisa a Booking igual que con la web.

**Nota:** `mobile_react_native/AGENTS.md` es un archivo genérico que crea
Expo; menciona Expo Router, pero esta app usa React Navigation (native-stack)
y funciona así. No hace falta cambiarlo.

## C. Lista de verificación antes de presentar

Haz esto tú, en tu computadora, y anota fecha y resultado:

1. **Backend en Azure:** abre en el navegador
   `https://alojamiento-karol-puce-c7dcf7f9fhcncrak.spaincentral-01.azurewebsites.net/api/v2/alojamientos/health`
   → debe responder `"semaforo": "GREEN"` o `"YELLOW"`.
2. **Swagger:** misma URL cambiando el final por `/api/docs`.
3. **Normalización 3FN:** aplica la migración 18 y la verificación (ver `database/README.md`).
4. **Pruebas del backend** (terminal de VS Code, en `booking-alojamiento`):
   ```powershell
   npm test -- --runInBand
   npm run build
   npm run lint
   ```
5. **App móvil:**
   ```powershell
   cd mobile_react_native
   npx tsc --noEmit
   npx expo start
   ```
   Escanea el QR con Expo Go y haz una reserva de prueba completa.
6. **Booking recibió el stock:** corre la consulta SQL de la sección
   "Smoke E2E contra Azure" del `README.md` y confirma `pendientes = 0`.
7. **Git:** guarda los cambios.
   ```powershell
   git add .
   git commit -m "Reto 3: documentacion de arquitectura, mapa del bus y normalizacion 3FN"
   git push
   ```
   El push a `main` vuelve a desplegar en Azure; como no cambió código, el
   comportamiento con Booking es el mismo.
